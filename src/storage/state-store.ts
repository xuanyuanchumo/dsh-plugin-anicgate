import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { AuditEvent } from '../contracts.js'
import type { SessionState } from '../model/types.js'
import type { PoolCacheSnapshot } from '../pool/pool.js'
import { sha256Hex } from '../cache/sha256.js'
import { canonicalize } from '../util/canonical.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'

/** v1.25：插件状态持久化（会话快照 / 工具池元数据缓存 / 审计事件），单一原子 JSON 文件 + .bak。 */
export const STATE_FILE = 'gateway-state.json'
export const STATE_BACKUP_FILE = 'gateway-state.json.bak'
export const STATE_SCHEMA_VERSION = 1 as const
export const MAX_STATE_BYTES = 8 * 1024 * 1024
const MAX_SNAPSHOT_TOOLS = 20_000
const MAX_AUDIT_EVENTS = 20_000

export interface SessionSnapshot {
  agentId: string
  updatedAt: number
  startedAt: number
  baseSet: string[]
  activeSet: string[]
  suspended: string[]
  denied: string[]
  feedbackQueue: string[]
  promotedTools: string[]
  deactivated: string[]
  manualActivated: string[]
  feedbackActivated: string[]
  workspaceKey: string | null
  workspaceRevision: number
  pinnedSnapshot: string[]
  steps: number
  lastStepKey: string | null
  appliedNames: string[] | null
  appliedFingerprint: string | null
  cooldownRemaining: number
  cacheHitStreak: number
  fingerprintChanges: number
  effectiveToolBudget: number
  effectiveTokenBudget: number
  adapterMode: string | null
  callCounts: Array<[string, number]>
}

export interface PersistedStateData {
  sessions: SessionSnapshot[]
  poolCache: PoolCacheSnapshot | null
  audit: AuditEvent[]
}

export interface StateLoadResult {
  loaded: boolean
  degraded: 'none' | 'backup' | 'reset'
  sessions: number
}

interface StateFileEnvelope {
  schemaVersion: 1
  updatedAt: number
  checksum: string
  data: PersistedStateData
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function sanitizeCallCounts(v: unknown): Array<[string, number]> {
  if (!Array.isArray(v) && !(v instanceof Map)) return []
  const out: Array<[string, number]> = []
  const seen = new Set<string>()
  const iter = v instanceof Map ? v.entries() : ((v as unknown[])[Symbol.iterator]?.() ?? [])
  for (const item of iter as Iterable<unknown>) {
    if (!Array.isArray(item) || item.length !== 2) continue
    const [name, count] = item
    if (typeof name !== 'string' || !TOOL_NAME_RE.test(name)) continue
    if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) continue
    if (seen.has(name) || out.length >= MAX_SNAPSHOT_TOOLS) continue
    seen.add(name)
    out.push([name, Math.floor(count)])
  }
  return out
}

export function sessionToSnapshot(
  state: SessionState,
  callCounts: Map<string, number> | undefined,
  updatedAt: number,
): SessionSnapshot {
  return {
    agentId: state.agentId,
    updatedAt,
    startedAt: state.startedAt,
    baseSet: [...state.baseSet],
    activeSet: [...state.activeSet],
    suspended: [...state.suspended],
    denied: [...state.denied],
    feedbackQueue: [...state.feedbackQueue],
    promotedTools: [...state.promotedTools],
    deactivated: [...(state.deactivated ?? new Set<string>())],
    manualActivated: [...(state.manualActivated ?? new Set<string>())],
    feedbackActivated: [...(state.feedbackActivated ?? new Set<string>())],
    workspaceKey: state.workspaceKey,
    workspaceRevision: state.workspaceRevision,
    pinnedSnapshot: [...state.pinnedSnapshot],
    steps: state.steps,
    lastStepKey: state.lastStepKey,
    appliedNames: state.appliedNames ? [...state.appliedNames] : null,
    appliedFingerprint: state.appliedFingerprint,
    cooldownRemaining: state.cooldownRemaining,
    cacheHitStreak: state.cacheHitStreak,
    fingerprintChanges: state.fingerprintChanges,
    effectiveToolBudget: state.effectiveToolBudget,
    effectiveTokenBudget: state.effectiveTokenBudget,
    adapterMode: state.adapterMode,
    callCounts: sanitizeCallCounts(callCounts),
  }
}

export function isValidSessionSnapshot(
  v: unknown,
  now: number,
  ttlMs: number,
): v is SessionSnapshot {
  if (!isRecord(v)) return false
  if (typeof v.agentId !== 'string' || v.agentId.length === 0 || v.agentId.length > 512)
    return false
  const updatedAt = v.updatedAt
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return false
  if (ttlMs > 0 && updatedAt < now - ttlMs) return false
  const arrOk = (x: unknown): boolean =>
    Array.isArray(x) &&
    x.length <= MAX_SNAPSHOT_TOOLS &&
    x.every((n) => typeof n === 'string' && TOOL_NAME_RE.test(n))
  for (const key of [
    'baseSet',
    'activeSet',
    'suspended',
    'denied',
    'feedbackQueue',
    'promotedTools',
    'deactivated',
    'manualActivated',
    'feedbackActivated',
    'pinnedSnapshot',
  ]) {
    if (!arrOk(v[key])) return false
  }
  if (v.appliedNames !== null && !arrOk(v.appliedNames)) return false
  if (
    v.workspaceKey !== null &&
    (typeof v.workspaceKey !== 'string' || v.workspaceKey.length > 8192)
  )
    return false
  if (v.lastStepKey !== null && (typeof v.lastStepKey !== 'string' || v.lastStepKey.length > 128))
    return false
  if (
    v.appliedFingerprint !== null &&
    (typeof v.appliedFingerprint !== 'string' || v.appliedFingerprint.length > 128)
  )
    return false
  if (v.adapterMode !== null && typeof v.adapterMode !== 'string') return false
  for (const key of [
    'startedAt',
    'workspaceRevision',
    'steps',
    'cooldownRemaining',
    'cacheHitStreak',
    'fingerprintChanges',
    'effectiveToolBudget',
    'effectiveTokenBudget',
  ]) {
    if (typeof v[key] !== 'number' || !Number.isFinite(v[key])) return false
  }
  if (!Array.isArray(v.callCounts)) return false
  for (const pair of v.callCounts) {
    if (!Array.isArray(pair) || pair.length !== 2) return false
    if (typeof pair[0] !== 'string' || !TOOL_NAME_RE.test(pair[0])) return false
    if (typeof pair[1] !== 'number' || !Number.isFinite(pair[1]) || pair[1] <= 0) return false
  }
  return true
}

function sanitizeAuditEvent(raw: unknown): AuditEvent | null {
  if (!isRecord(raw)) return null
  const ts = raw.ts
  const kind = raw.kind
  const actor = raw.actor
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return null
  if (typeof kind !== 'string' || kind.length === 0 || kind.length > 80) return null
  if (actor !== 'policy' && actor !== 'user' && actor !== 'guard' && actor !== 'system') return null
  const ev: AuditEvent = { ts, kind: kind.slice(0, 80), actor }
  if (typeof raw.tool === 'string' && raw.tool.length <= 80) ev.tool = raw.tool
  if (typeof raw.reasonCode === 'string' && raw.reasonCode.length <= 64)
    ev.reasonCode = raw.reasonCode
  if (typeof raw.workspace === 'string' && raw.workspace.length <= 80) ev.workspace = raw.workspace
  if (isRecord(raw.detail)) {
    const detail: Record<string, string | number | boolean> = {}
    for (const [k, value] of Object.entries(raw.detail)) {
      if (SENSITIVE_AUDIT_KEYS.has(k)) continue
      if (typeof value === 'string') detail[k] = value.slice(0, 80)
      else if (typeof value === 'number' || typeof value === 'boolean') detail[k] = value
    }
    if (Object.keys(detail).length > 0) ev.detail = detail
  }
  return ev
}

const SENSITIVE_AUDIT_KEYS = new Set(['path', 'canonical', 'key', 'workspaceKey', 'roots', 'raw'])

function checksumOf(schemaVersion: number, updatedAt: number, data: PersistedStateData): string {
  return sha256Hex(canonicalize({ schemaVersion, updatedAt, data }))
}

function parseStateFile(text: string, now: number, ttlMs: number): PersistedStateData | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(raw) || raw.schemaVersion !== STATE_SCHEMA_VERSION) return null
  if (typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt)) return null
  if (typeof raw.checksum !== 'string' || !isRecord(raw.data)) return null
  const sessionsRaw = raw.data.sessions
  const auditRaw = raw.data.audit
  const poolCacheRaw = raw.data.poolCache
  if (!Array.isArray(sessionsRaw) || !Array.isArray(auditRaw)) return null
  const data: PersistedStateData = {
    sessions: sessionsRaw.filter((s): s is SessionSnapshot =>
      isValidSessionSnapshot(s, now, ttlMs),
    ),
    poolCache: isRecord(poolCacheRaw) ? (poolCacheRaw as unknown as PoolCacheSnapshot) : null,
    audit: auditRaw
      .map(sanitizeAuditEvent)
      .filter((e): e is AuditEvent => e !== null)
      .slice(-MAX_AUDIT_EVENTS),
  }
  const expected = checksumOf(STATE_SCHEMA_VERSION, raw.updatedAt, data)
  if (expected !== raw.checksum) return null
  return data
}

async function readSafe(path: string): Promise<string | null> {
  try {
    const st = await fs.lstat(path)
    if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_STATE_BYTES) return null
    return await fs.readFile(path, 'utf8')
  } catch {
    return null
  }
}

export class StateStore {
  private loaded = false
  private loadResult: StateLoadResult = { loaded: false, degraded: 'none', sessions: 0 }
  private sessions = new Map<string, SessionSnapshot>()
  private poolCache: PoolCacheSnapshot | null = null
  private audit: AuditEvent[] = []
  private auditProvider: (() => AuditEvent[]) | null = null
  private dirty = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private writeChain: Promise<void> = Promise.resolve()

  constructor(
    private readonly opts: {
      dir: string
      now: () => number
      debounceMs: () => number
      ttlMs: () => number
      maxSnapshots: () => number
    },
  ) {}

  get enabledDir(): string {
    return this.opts.dir
  }

  async load(): Promise<StateLoadResult> {
    if (this.loaded) return this.loadResult
    this.loaded = true
    const now = this.opts.now()
    const ttlMs = this.opts.ttlMs()
    const mainText = await readSafe(join(this.opts.dir, STATE_FILE))
    const bakText = await readSafe(join(this.opts.dir, STATE_BACKUP_FILE))
    let data: PersistedStateData | null = null
    let degraded: StateLoadResult['degraded'] = 'none'
    if (mainText !== null) data = parseStateFile(mainText, now, ttlMs)
    if (!data && bakText !== null) {
      data = parseStateFile(bakText, now, ttlMs)
      if (data) degraded = 'backup'
    }
    if (!data && (mainText !== null || bakText !== null)) degraded = 'reset'
    if (data) {
      for (const s of data.sessions) this.sessions.set(s.agentId, s)
      this.poolCache = data.poolCache
      this.audit = data.audit
      this.pruneSnapshots()
    }
    this.loadResult = { loaded: true, degraded, sessions: this.sessions.size }
    return this.loadResult
  }

  loadResultInfo(): StateLoadResult {
    return this.loadResult
  }

  getSession(agentId: string): SessionSnapshot | undefined {
    return this.sessions.get(agentId)
  }

  putSession(snapshot: SessionSnapshot): boolean {
    if (!isValidSessionSnapshot(snapshot, 0, 0)) return false
    const prev = this.sessions.get(snapshot.agentId)
    if (
      prev &&
      prev.updatedAt === snapshot.updatedAt &&
      canonicalize(prev) === canonicalize(snapshot)
    )
      return false
    this.sessions.set(snapshot.agentId, snapshot)
    this.pruneSnapshots()
    this.markDirty()
    return true
  }

  deleteSession(agentId: string): void {
    if (!this.sessions.delete(agentId)) return
    this.markDirty()
  }

  private pruneSnapshots(): void {
    const now = this.opts.now()
    const ttlMs = this.opts.ttlMs()
    for (const [id, snap] of this.sessions) {
      if (ttlMs > 0 && snap.updatedAt < now - ttlMs) this.sessions.delete(id)
    }
    const max = Math.max(1, this.opts.maxSnapshots())
    if (this.sessions.size <= max) return
    const ordered = [...this.sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt)
    for (const snap of ordered.slice(max)) this.sessions.delete(snap.agentId)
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
    const wait = Math.max(50, this.opts.debounceMs())
    this.timer = setTimeout(() => {
      this.timer = null
      void this.flush().catch(() => {})
    }, wait)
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
    if (!this.dirty) return this.writeChain
    this.dirty = false
    const data = this.buildData()
    const updatedAt = this.opts.now()
    const next = this.writeChain.then(async () => {
      const ok = await this.write(data, updatedAt)
      if (!ok) {
        this.dirty = true
        throw new Error('state_persist_failed')
      }
    })
    this.writeChain = next.catch(() => {})
    return next
  }

  private async write(data: PersistedStateData, updatedAt: number): Promise<boolean> {
    const mainPath = join(this.opts.dir, STATE_FILE)
    const bakPath = join(this.opts.dir, STATE_BACKUP_FILE)
    const tmpPath = join(
      this.opts.dir,
      `.gateway-state.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`,
    )
    try {
      const envelope: StateFileEnvelope = {
        schemaVersion: STATE_SCHEMA_VERSION,
        updatedAt,
        data,
        checksum: checksumOf(STATE_SCHEMA_VERSION, updatedAt, data),
      }
      const text = JSON.stringify(envelope)
      if (Buffer.byteLength(text, 'utf8') > MAX_STATE_BYTES) return false
      await fs.mkdir(this.opts.dir, { recursive: true, mode: 0o700 })
      try {
        const dst = await fs.lstat(this.opts.dir)
        if (!dst.isDirectory() || dst.isSymbolicLink()) return false
      } catch {
        return false
      }
      await fs.chmod(this.opts.dir, 0o700).catch(() => {})
      const fh = await fs.open(tmpPath, 'w', 0o600)
      try {
        await fh.writeFile(text, 'utf8')
        await fh.sync()
      } finally {
        await fh.close()
      }
      const current = await readSafe(mainPath)
      if (current !== null && parseStateFile(current, this.opts.now(), 0) !== null) {
        try {
          await fs.copyFile(mainPath, bakPath)
          await fs.chmod(bakPath, 0o600).catch(() => {})
        } catch {
          // 备份失败不阻断主文件替换
        }
      }
      await fs.rename(tmpPath, mainPath)
      await fs.chmod(mainPath, 0o600).catch(() => {})
      return true
    } catch {
      await fs.rm(tmpPath, { force: true }).catch(() => {})
      return false
    }
  }
}
