/**
 * v1.32：持久化状态编解码/清洗纯函数域（从 storage/state-store.ts 拆分）。
 * 负责常量与快照/状态接口、SessionSnapshot 构造与校验、审计事件/池缓存清洗、checksum 计算与状态文件解析；
 * 不触碰文件系统；StateStore 的加载/写盘/防抖/清理仍位于 state-store.ts，并经兼容再导出暴露公开 API。
 */
import type { AuditEvent } from '../contracts.js'
import type { SessionState } from '../model/types.js'
import type { PoolCacheSnapshot } from '../pool/pool.js'
import { sha256Hex } from '../cache/sha256.js'
import { canonicalize } from '../util/canonical.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'

export const STATE_FILE = 'gateway-state.json'
export const STATE_BACKUP_FILE = 'gateway-state.json.bak'
export const STATE_SCHEMA_VERSION = 1 as const
export const MAX_STATE_BYTES = 8 * 1024 * 1024
const MAX_SNAPSHOT_TOOLS = 20_000
export const MAX_AUDIT_EVENTS = 20_000
const MAX_AUDIT_DETAIL_KEYS = 32
const MAX_POOL_DERIVED = 20_000
const MAX_POOL_TOKENS = 40_000
export const MAX_LOAD_SESSIONS = 8192
export const STALE_TMP_MS = 10 * 60_000
export const TMP_PREFIX = '.gateway-state.'
export const ADAPTIVE_DEBOUNCE_MAX_MS = 5000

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

export interface StateFileEnvelope {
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
export function snapshotDigest(s: SessionSnapshot): string {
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

export function checksumOf(schemaVersion: number, updatedAt: number, data: unknown): string {
  return sha256Hex(canonicalize({ schemaVersion, updatedAt, data }))
}

export function parseStateFile(
  text: string,
  now: number,
  ttlMs: number,
): PersistedStateData | null {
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
