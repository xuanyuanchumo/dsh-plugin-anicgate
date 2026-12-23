import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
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
const MAX_AUDIT_DETAIL_KEYS = 32
const MAX_POOL_DERIVED = 20_000
const MAX_POOL_TOKENS = 40_000
const MAX_LOAD_SESSIONS = 8192
const STALE_TMP_MS = 10 * 60_000
const TMP_PREFIX = '.gateway-state.'
const ADAPTIVE_DEBOUNCE_MAX_MS = 5000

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

export interface StateStoreStats {
  writes: number
  writeFailures: number
  coalesced: number
  lastWriteMs: number
  bytes: number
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

const SNAPSHOT_LIST_KEYS = [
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
] as const

const SNAPSHOT_NUMBER_KEYS = [
  'startedAt',
  'workspaceRevision',
  'steps',
  'cooldownRemaining',
  'cacheHitStreak',
  'fingerprintChanges',
  'effectiveToolBudget',
  'effectiveTokenBudget',
] as const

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
  for (const key of SNAPSHOT_LIST_KEYS) {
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
  if (v.adapterMode !== null && (typeof v.adapterMode !== 'string' || v.adapterMode.length > 64))
    return false
  for (const key of SNAPSHOT_NUMBER_KEYS) {
    if (typeof v[key] !== 'number' || !Number.isFinite(v[key])) return false
  }
  if (!Array.isArray(v.callCounts) || v.callCounts.length > MAX_SNAPSHOT_TOOLS) return false
  const seenCounts = new Set<string>()
  for (const pair of v.callCounts) {
    if (!Array.isArray(pair) || pair.length !== 2) return false
    if (typeof pair[0] !== 'string' || !TOOL_NAME_RE.test(pair[0])) return false
    if (seenCounts.has(pair[0])) return false
    seenCounts.add(pair[0])
    if (typeof pair[1] !== 'number' || !Number.isFinite(pair[1]) || pair[1] <= 0) return false
  }
  return true
}

/** v1.26：白名单投影，剥离未知字段并限制数组/计数字段，防止状态文件携带冗余数据进入内存。 */
export function sanitizeSessionSnapshot(
  v: unknown,
  now: number,
  ttlMs: number,
): SessionSnapshot | null {
  if (!isValidSessionSnapshot(v, now, ttlMs)) return null
  const clean: SessionSnapshot = {
    agentId: v.agentId,
    updatedAt: v.updatedAt,
    startedAt: v.startedAt,
    baseSet: [...v.baseSet],
    activeSet: [...v.activeSet],
    suspended: [...v.suspended],
    denied: [...v.denied],
    feedbackQueue: [...v.feedbackQueue],
    promotedTools: [...v.promotedTools],
    deactivated: [...v.deactivated],
    manualActivated: [...v.manualActivated],
    feedbackActivated: [...v.feedbackActivated],
    workspaceKey: v.workspaceKey,
    workspaceRevision: v.workspaceRevision,
    pinnedSnapshot: [...v.pinnedSnapshot],
    steps: v.steps,
    lastStepKey: v.lastStepKey,
    appliedNames: v.appliedNames ? [...v.appliedNames] : null,
    appliedFingerprint: v.appliedFingerprint,
    cooldownRemaining: v.cooldownRemaining,
    cacheHitStreak: v.cacheHitStreak,
    fingerprintChanges: v.fingerprintChanges,
    effectiveToolBudget: v.effectiveToolBudget,
    effectiveTokenBudget: v.effectiveTokenBudget,
    adapterMode: v.adapterMode,
    callCounts: sanitizeCallCounts(v.callCounts),
  }
  return clean
}

/** 内容指纹（忽略 updatedAt）：用于跳过仅时间戳变化的重复快照写盘。 */
function snapshotDigest(s: SessionSnapshot): string {
  return JSON.stringify([
    s.agentId,
    s.startedAt,
    s.baseSet,
    s.activeSet,
    s.suspended,
    s.denied,
    s.feedbackQueue,
    s.promotedTools,
    s.deactivated,
    s.manualActivated,
    s.feedbackActivated,
    s.workspaceKey,
    s.workspaceRevision,
    s.pinnedSnapshot,
    s.steps,
    s.lastStepKey,
    s.appliedNames,
    s.appliedFingerprint,
    s.cooldownRemaining,
    s.cacheHitStreak,
    s.fingerprintChanges,
    s.effectiveToolBudget,
    s.effectiveTokenBudget,
    s.adapterMode,
    s.callCounts,
  ])
}

const SENSITIVE_AUDIT_KEYS = new Set([
  'path',
  'canonical',
  'key',
  'workspaceKey',
  'roots',
  'raw',
  '__proto__',
  'constructor',
  'prototype',
])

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
    let keys = 0
    for (const [k, value] of Object.entries(raw.detail)) {
      if (keys >= MAX_AUDIT_DETAIL_KEYS) break
      if (k.length === 0 || k.length > 64 || SENSITIVE_AUDIT_KEYS.has(k)) continue
      if (typeof value === 'string') {
        detail[k] = value.slice(0, 80)
        keys += 1
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        detail[k] = value
        keys += 1
      }
    }
    if (Object.keys(detail).length > 0) ev.detail = detail
  }
  return ev
}

function sanitizePoolCache(raw: unknown): PoolCacheSnapshot | null {
  if (!isRecord(raw)) return null
  if (typeof raw.synonymsKey !== 'string' || raw.synonymsKey.length > 65_536) return null
  if (!Array.isArray(raw.derived) || !Array.isArray(raw.tokens)) return null
  const derived: PoolCacheSnapshot['derived'] = []
  for (const e of raw.derived.slice(0, MAX_POOL_DERIVED)) {
    if (!isRecord(e)) continue
    if (typeof e.name !== 'string' || !TOOL_NAME_RE.test(e.name)) continue
    if (typeof e.key !== 'string' || e.key.length > 8192) continue
    if (!Array.isArray(e.tags) || !Array.isArray(e.keywords)) continue
    const tags = e.tags
      .filter((t): t is string => typeof t === 'string' && t.length <= 64)
      .slice(0, 16)
    const keywords = e.keywords
      .filter((k): k is string => typeof k === 'string' && k.length <= 48)
      .slice(0, 64)
    derived.push({ name: e.name, key: e.key, tags, keywords })
  }
  const tokens: PoolCacheSnapshot['tokens'] = []
  for (const pair of raw.tokens.slice(0, MAX_POOL_TOKENS)) {
    if (!Array.isArray(pair) || pair.length !== 2) continue
    const [digest, value] = pair
    if (
      typeof digest !== 'string' ||
      digest.length < 8 ||
      digest.length > 128 ||
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0
    )
      continue
    tokens.push([digest, Math.floor(value)])
  }
  return { synonymsKey: raw.synonymsKey, derived, tokens }
}

function checksumOf(schemaVersion: number, updatedAt: number, data: unknown): string {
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
  // v1.26：先对原始落盘 data 校验 checksum，再清洗（避免清洗截断导致合法文件被误判损坏）。
  if (checksumOf(STATE_SCHEMA_VERSION, raw.updatedAt, raw.data) !== raw.checksum) return null
  const sessionsRaw = raw.data.sessions
  const auditRaw = raw.data.audit
  const poolCacheRaw = raw.data.poolCache
  if (!Array.isArray(sessionsRaw) || !Array.isArray(auditRaw)) return null
  const sessions: SessionSnapshot[] = []
  const seenAgents = new Set<string>()
  for (const s of sessionsRaw.slice(0, MAX_LOAD_SESSIONS)) {
    const clean = sanitizeSessionSnapshot(s, now, ttlMs)
    if (!clean || seenAgents.has(clean.agentId)) continue
    seenAgents.add(clean.agentId)
    sessions.push(clean)
  }
  return {
    sessions,
    poolCache: sanitizePoolCache(poolCacheRaw),
    audit: auditRaw
      .map(sanitizeAuditEvent)
      .filter((e): e is AuditEvent => e !== null)
      .slice(-MAX_AUDIT_EVENTS),
  }
}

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
