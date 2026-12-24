import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import type { AuditEvent } from '../contracts.js'
import type { PoolCacheSnapshot } from '../pool/pool.js'

/** v1.25：插件状态持久化（会话快照 / 工具池元数据缓存 / 审计事件），单一原子 JSON 文件 + .bak。 */
import {
  ADAPTIVE_DEBOUNCE_MAX_MS,
  MAX_AUDIT_EVENTS,
  MAX_STATE_BYTES,
  STATE_BACKUP_FILE,
  STATE_FILE,
  STATE_SCHEMA_VERSION,
  STALE_TMP_MS,
  TMP_PREFIX,
  checksumOf,
  isValidSessionSnapshot,
  parseStateFile,
  snapshotDigest,
  type PersistedStateData,
  type SessionSnapshot,
  type StateFileEnvelope,
  type StateLoadResult,
  type StateStoreStats,
} from './state-codec.js'
export {
  MAX_STATE_BYTES,
  STATE_BACKUP_FILE,
  STATE_FILE,
  STATE_SCHEMA_VERSION,
  isValidSessionSnapshot,
  sanitizeSessionSnapshot,
  sessionToSnapshot,
  type PersistedStateData,
  type SessionSnapshot,
  type StateLoadResult,
  type StateStoreStats,
} from './state-codec.js'

async function readSafe(path: string): Promise<string | null> {
  try {
    const st = await fs.lstat(path)
    if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_STATE_BYTES) return null
    const buf = await fs.readFile(path)
    if (buf.length > MAX_STATE_BYTES) return null
    return buf.toString('utf8')
  } catch {
    return null
  }
}

const STALE_TMP_RE = /^\.gateway-state\.\d+\.[a-z0-9]+\.tmp$/

export class StateStore {
  private loaded = false
  private loadPromise: Promise<StateLoadResult> | null = null
  private loadResult: StateLoadResult = { loaded: false, degraded: 'none', sessions: 0 }
  private sessions = new Map<string, SessionSnapshot>()
  private sessionDigests = new Map<string, string>()
  private poolCache: PoolCacheSnapshot | null = null
  private audit: AuditEvent[] = []
  private auditProvider: (() => AuditEvent[]) | null = null
  private dirty = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private flushing: Promise<void> | null = null
  private mainKnownValid = false
  private lastWriteMs = 0
  private statsData: StateStoreStats = {
    writes: 0,
    writeFailures: 0,
    coalesced: 0,
    lastWriteMs: 0,
    bytes: 0,
  }

  constructor(
    private readonly opts: {
      dir: string
      now: () => number
      debounceMs: () => number
      ttlMs: () => number
      maxSnapshots: () => number
      /** v1.27：写盘失败通知（错误观测接线；回调抛错不影响重试）。 */
      onWriteFailed?: (failures: number) => void
    },
  ) {}

  get enabledDir(): string {
    return this.opts.dir
  }

  load(): Promise<StateLoadResult> {
    if (this.loadPromise) return this.loadPromise
    this.loadPromise = this.doLoad()
    return this.loadPromise
  }

  private async doLoad(): Promise<StateLoadResult> {
    this.loaded = true
    const now = this.opts.now()
    const ttlMs = this.opts.ttlMs()
    const mainText = await readSafe(join(this.opts.dir, STATE_FILE))
    const bakText = await readSafe(join(this.opts.dir, STATE_BACKUP_FILE))
    let data: PersistedStateData | null = null
    let degraded: StateLoadResult['degraded'] = 'none'
    let mainValid = false
    if (mainText !== null) {
      data = parseStateFile(mainText, now, ttlMs)
      if (data) mainValid = true
    }
    if (!data && bakText !== null) {
      data = parseStateFile(bakText, now, ttlMs)
      if (data) degraded = 'backup'
    }
    if (!data && (mainText !== null || bakText !== null)) degraded = 'reset'
    this.mainKnownValid = mainValid
    if (data) {
      for (const s of data.sessions) {
        this.sessions.set(s.agentId, s)
        this.sessionDigests.set(s.agentId, snapshotDigest(s))
      }
      this.poolCache = data.poolCache
      this.audit = data.audit
      this.pruneSnapshots()
    }
    this.loadResult = { loaded: true, degraded, sessions: this.sessions.size }
    await this.cleanupStaleTmp()
    return this.loadResult
  }

  private async cleanupStaleTmp(): Promise<void> {
    try {
      const names = await fs.readdir(this.opts.dir)
      const cutoff = Date.now() - STALE_TMP_MS
      for (const name of names) {
        if (!name.startsWith(TMP_PREFIX) || !STALE_TMP_RE.test(name)) continue
        const path = join(this.opts.dir, name)
        try {
          const st = await fs.lstat(path)
          if (!st.isFile() || st.isSymbolicLink()) continue
          if (st.mtimeMs >= cutoff) continue
          await fs.rm(path, { force: true })
        } catch {
          // 单个陈旧临时文件清理失败不影响加载
        }
      }
    } catch {
      // 目录不可读时忽略
    }
  }

  loadResultInfo(): StateLoadResult {
    return this.loadResult
  }

  stats(): StateStoreStats {
    return { ...this.statsData, lastWriteMs: this.lastWriteMs }
  }

  getSession(agentId: string): SessionSnapshot | undefined {
    return this.sessions.get(agentId)
  }

  putSession(snapshot: SessionSnapshot): boolean {
    if (!isValidSessionSnapshot(snapshot, 0, 0)) return false
    const prev = this.sessions.get(snapshot.agentId)
    const digest = snapshotDigest(snapshot)
    if (prev && this.sessionDigests.get(snapshot.agentId) === digest) {
      // v1.26：状态内容未变化时仅刷新内存 TTL 时间戳（不修改调用方快照），不触发整文件写盘。
      if (prev.updatedAt !== snapshot.updatedAt)
        this.sessions.set(snapshot.agentId, { ...prev, updatedAt: snapshot.updatedAt })
      return false
    }
    this.sessions.set(snapshot.agentId, snapshot)
    this.sessionDigests.set(snapshot.agentId, digest)
    this.pruneSnapshots()
    this.markDirty()
    return true
  }

  deleteSession(agentId: string): void {
    this.sessionDigests.delete(agentId)
    if (!this.sessions.delete(agentId)) return
    this.markDirty()
  }

  private pruneSnapshots(): void {
    const now = this.opts.now()
    const ttlMs = this.opts.ttlMs()
    for (const [id, snap] of this.sessions) {
      if (ttlMs > 0 && snap.updatedAt < now - ttlMs) {
        this.sessions.delete(id)
        this.sessionDigests.delete(id)
      }
    }
    const max = Math.max(1, this.opts.maxSnapshots())
    if (this.sessions.size <= max) return
    const ordered = [...this.sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt)
    for (const snap of ordered.slice(max)) {
      this.sessions.delete(snap.agentId)
      this.sessionDigests.delete(snap.agentId)
    }
  }

  setPoolCache(cache: PoolCacheSnapshot | null): void {
    this.poolCache = cache
    this.markDirty()
  }

  getPoolCache(): PoolCacheSnapshot | null {
    return this.poolCache
  }

  setAudit(events: readonly AuditEvent[]): void {
    this.audit = events.slice(-MAX_AUDIT_EVENTS).map((e) => ({ ...e }))
    this.markDirty()
  }

  /** v1.25：按需拉取审计事件（避免每次审计 push 都复制整表）；空 provider 表示不持久化审计。 */
  setAuditProvider(provider: (() => AuditEvent[]) | null): void {
    this.auditProvider = provider
  }

  /** 标记状态为脏并安排防抖落盘（owner 已完成内存态同步时调用）。 */
  touch(): void {
    if (!this.loaded) return
    this.markDirty()
  }

  getAudit(): AuditEvent[] {
    return this.audit.map((e) => ({
      ...e,
      ...(e.detail ? { detail: { ...e.detail } } : {}),
    }))
  }

  private markDirty(): void {
    this.dirty = true
    this.schedule()
  }

  private schedule(): void {
    if (this.timer) return
    const base = Math.max(50, this.opts.debounceMs())
    // v1.26：写盘变慢时按上次耗时自适应退避，降低高频步骤下的写放大；上限 5s。
    const adaptive =
      this.lastWriteMs > 0
        ? Math.min(ADAPTIVE_DEBOUNCE_MAX_MS, Math.max(base, Math.ceil(this.lastWriteMs * 3)))
        : base
    this.timer = setTimeout(() => {
      this.timer = null
      void this.flush().catch(() => {})
    }, adaptive)
    if (typeof (this.timer as { unref?: () => void }).unref === 'function')
      (this.timer as unknown as { unref: () => void }).unref()
  }

  private buildData(): PersistedStateData {
    let audit = this.audit
    if (this.auditProvider) {
      try {
        audit = this.auditProvider()
      } catch {
        audit = this.audit
      }
    }
    return {
      sessions: [...this.sessions.values()].sort((a, b) => a.updatedAt - b.updatedAt),
      poolCache: this.poolCache,
      audit: audit.slice(-MAX_AUDIT_EVENTS),
    }
  }

  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.flushing) {
      // v1.26：单飞合并 —— 写盘进行中到达的脏状态不堆积多份快照，由当前循环续写最新一份。
      if (this.dirty) this.statsData.coalesced += 1
      return this.flushing
    }
    if (!this.dirty) return Promise.resolve()
    this.flushing = this.drainFlush().finally(() => {
      this.flushing = null
    })
    return this.flushing
  }

  private async drainFlush(): Promise<void> {
    let failed: Error | null = null
    while (this.dirty) {
      this.dirty = false
      const data = this.buildData()
      const updatedAt = this.opts.now()
      const started = performance.now()
      const ok = await this.write(data, updatedAt)
      this.lastWriteMs = Math.round((performance.now() - started) * 100) / 100
      this.statsData.lastWriteMs = this.lastWriteMs
      if (!ok) {
        this.statsData.writeFailures += 1
        this.dirty = true
        this.schedule()
        failed = new Error('state_persist_failed')
        try {
          this.opts.onWriteFailed?.(this.statsData.writeFailures)
        } catch {
          // ignore callback failure
        }
        break
      }
      this.statsData.writes += 1
    }
    if (failed) throw failed
  }

  private async write(data: PersistedStateData, updatedAt: number): Promise<boolean> {
    const mainPath = join(this.opts.dir, STATE_FILE)
    const bakPath = join(this.opts.dir, STATE_BACKUP_FILE)
    const tmpPath = join(
      this.opts.dir,
      `${TMP_PREFIX}${process.pid}.${Math.random().toString(36).slice(2)}.tmp`,
    )
    try {
      const envelope: StateFileEnvelope = {
        schemaVersion: STATE_SCHEMA_VERSION,
        updatedAt,
        data,
        checksum: checksumOf(STATE_SCHEMA_VERSION, updatedAt, data),
      }
      const text = JSON.stringify(envelope)
      const bytes = Buffer.byteLength(text, 'utf8')
      if (bytes > MAX_STATE_BYTES) return false
      await fs.mkdir(this.opts.dir, { recursive: true, mode: 0o700 })
      try {
        const dst = await fs.lstat(this.opts.dir)
        if (!dst.isDirectory() || dst.isSymbolicLink()) return false
      } catch {
        return false
      }
      await fs.chmod(this.opts.dir, 0o700).catch(() => {})
      const fh = await fs.open(tmpPath, 'wx', 0o600)
      try {
        await fh.writeFile(text, 'utf8')
        await fh.sync()
      } finally {
        await fh.close()
      }
      // v1.26：不再每次写盘重读并解析主文件校验（CPU/IO 双省）；仅在已知主文件有效时轮转备份。
      if (this.mainKnownValid) {
        try {
          // v1.26：备份目标若被替换为符号链接/非普通文件则先移除，避免 copyFile 跟随链接写到目录外。
          try {
            const bst = await fs.lstat(bakPath)
            if (bst.isSymbolicLink() || !bst.isFile()) await fs.rm(bakPath, { force: true })
          } catch {
            // 备份文件尚不存在
          }
          await fs.copyFile(mainPath, bakPath)
          await fs.chmod(bakPath, 0o600).catch(() => {})
        } catch {
          // 备份失败不阻断主文件替换
        }
      }
      await fs.rename(tmpPath, mainPath)
      await fs.chmod(mainPath, 0o600).catch(() => {})
      this.mainKnownValid = true
      this.statsData.bytes = bytes
      return true
    } catch {
      await fs.rm(tmpPath, { force: true }).catch(() => {})
      return false
    }
  }
}
