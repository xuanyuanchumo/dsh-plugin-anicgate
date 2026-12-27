/** 浏览器面板使用的 DTO（与 docs/网关端规范/04 契约保持一致；字段只增不减）。 */

export * from './types-session.js'
export type AdapterMode = 'scope-restrict' | 'dispatch-proxy' | 'observe-only'
export type UnmanagedPolicy = 'progressive' | 'pass-through' | 'deny'
export type WorkspaceMode = 'inherit' | 'custom'
export type AutoPullMode = 'off' | 'suggest' | 'auto'
export type ToolState = 'pinned' | 'eligible' | 'denied'

export interface GatewayCapabilities {
  restrict: boolean
  guard: boolean
  preExecute: boolean
  toolsChange: boolean
  preStep: boolean
  getAll: boolean
  schemas: boolean
  rootRead: boolean
  deferLoading: boolean
  tokenCounter: boolean
  webServer: boolean
  workingDirectory: boolean
  /** v1.17：宿主 agentPresets 作用域枚举 / workspaceRegistry 能力（旧宿主可能缺省）。 */
  agentPresets?: boolean
  workspaceRegistry?: boolean
}

export interface HostWorkspaceMeta {
  id: string
  title: string
  sessionCount: number
  createdAt?: string
  updatedAt?: string
}

export interface HostWorkspaceSyncInfo {
  supported: boolean
  synced: number
}

export interface BlockedItem {
  name: string
  code: string
}

export interface ReasonItem {
  type: string
  tool?: string
  score?: number
  detail?: string
}

export interface SessionSummary {
  index: string
  /** v1.38：稳定不透明会话引用（sr_<16hex>）。 */
  sessionRef?: string
  startedAt: number
  steps: number
  activeCount: number
  workspaceIndex?: string
}

export interface SessionView {
  index: string
  sessionRef?: string
  baseSet: string[]
  pinnedSnapshot?: string[]
  activeSet: string[]
  suspended: string[]
  denied: string[]
  workspace?: null | {
    index: string
    mode: WorkspaceMode
    source: string
    pinnedCount: number
    deniedCount: number
    reconciledRevision: number | null
  }
  overBudget: boolean
  candidateHint?: string[]
  fingerprint: string
  cacheHitStreak: number
  fingerprintChanges: number
  cooldownRemaining: number
  tokenEstimate: number
  /** v1.20：实际可见工具数 / token / 节省比例。 */
  visibleCount?: number
  visibleTokens?: number
  tokenSavedRatio?: number
  /** v1.24：模型实际可见工具数、宿主强制可见豁免工具与激活来源分布。 */
  modelVisibleCount?: number
  hostExemptVisibleCount?: number
  hostExemptVisibleNames?: string[]
  activationSources?: { base: number; manual: number; feedback: number }
  admissionPolicy?: 'open' | 'legacy-cap'
  budgetEnforced?: boolean
  /** v1.22：预设感知、频率晋升与动态预算视图字段。 */
  presetId?: string
  presetToolCount?: number
  /** v1.29：会话 Agent Preset 包含的官方工具集规模与最小常驻观测。 */
  presetToolsetCount?: number
  presetToolsetApplied?: boolean
  presetToolsetBaseCount?: number
  promotedTools?: string[]
  budgetTools?: number
  budgetTokens?: number
  budgetDynamic?: boolean
  /** v1.23：PTC 投影会话直通模式。 */
  ptcBypass?: boolean
  steps: number
  lastChange: null | { step: number; reasons: ReasonItem[]; blocked: BlockedItem[]; at: number }
}

export interface GatewayStatus {
  gateway: {
    version: string
    apiVersion: string
    enabled: boolean
    mode: AdapterMode
    unmanagedPolicy?: UnmanagedPolicy
    admissionPolicy?: 'open' | 'legacy-cap'
    effectiveMode?: 'scope-restrict' | 'observe-only'
    degraded: boolean
    degradedReason?: string
    degradedRetryInMs?: number
    configRevision: number
    workspaces?: {
      total: number
      configured: number
      degraded: null | 'backup' | 'reset'
      hostSupported?: boolean
      hostSynced?: number
    }
    capabilities: GatewayCapabilities
    /** v1.25：本地状态持久化观测（会话快照/元数据缓存/审计）；v1.28 loaded 表示已真正完成加载。 */
    persistence?: {
      configured: boolean
      enabled: boolean
      loaded: boolean
      degraded: 'none' | 'backup' | 'reset'
      cacheEnabled: boolean
      auditEnabled: boolean
      snapshots: number
      writes?: number
      writeFailures?: number
      coalesced?: number
      lastWriteMs?: number
      bytes?: number
    }
    /** v1.27：最近错误摘要（最多 5 条，跨会话聚合；完整诊断见 GET /diagnostics）。 */
    errors?: DiagnosticsError[]
  }
  pool: {
    total: number
    available: number
    managed: number
    unmanaged: number
    pending: number
    overflow: number
    overflowNames?: string[]
    /** v1.25：有效池容量（null=不限；正数=动态扩容后的软容量）与 TTL-LRU 缓存统计。 */
    capacity?: number | null
    capacityExpanded?: boolean
    cache?: {
      hits: number
      misses: number
      expired: number
      evictions: number
      size: number
      capacity: number
    }
    tokenEstimateTotal: number
    /** v1.20：常驻/默认可见集 token 估算、预计节省与宿主 deferLoading 数量。 */
    baseTokenEstimate?: number
    estimatedTokenSaved?: number
    deferLoading?: number
    /** v1.17：插件分组数。 */
    plugins?: number
  }
  sessions: SessionSummary[]
  session: SessionView | null
}

export interface PoolEntry {
  name: string
  managed: boolean
  available: boolean
  reasonCode?: string
  tokens: number | null
  tags: string[]
  baseCandidate: boolean
  state: 'active' | 'suspended' | 'denied' | 'absent' | 'manual'
  deniedBy?: 'user' | 'workspace'
  pluginId: string | null
  inferred?: boolean
}

/** v1.19：宿主本地化文本与动态插件目录条目。 */
export interface LocalizedPluginText {
  zh?: string
  en?: string
}

export type PoolPluginPhase = 'active' | 'loading' | 'pending' | 'failed' | 'unloading' | null
export type PoolPluginOrigin = 'official' | 'installed' | 'runtime' | 'preset'

export interface PoolPluginInfo {
  pluginId: string
  title: LocalizedPluginText
  description?: LocalizedPluginText
  version?: string
  icon?: string
  enabled: boolean
  phase: PoolPluginPhase
  origin: PoolPluginOrigin
  installed: boolean
  presets?: string[]
  toolCount: number
  availableCount: number
  managedCount: number
}

export interface PoolPluginsEnvelope {
  supported: boolean
  sources: string[]
  capturedAt: number
  hostPluginTotal: number
  hostPluginActive: number
  hostPluginInstalled: number
  unownedCount: number
  plugins: PoolPluginInfo[]
}

export interface ToolExplain {
  tool: string
  inPool: boolean
  managed: boolean
  baseCandidate: boolean
  inferred?: boolean
  state: 'active' | 'suspended' | 'denied' | 'absent' | 'unknown'
  unlock?: { triggerRank: number; score: number; signals: { kind: string; weight: number }[] }
  blocked?: { code: string; hint: string }
  nextStepHint: string
}

export interface ManualResult {
  ok: boolean
  code?: string
  activeSetSize?: number
}

export interface AuditEvent {
  ts: number
  kind: string
  actor: 'policy' | 'user' | 'guard' | 'system'
  tool?: string
  reasonCode?: string
  workspace?: string
  detail?: Record<string, string | number | boolean>
}

/** v1.17：审计查询结果与分面。 */
export interface AuditQueryResult {
  items: AuditEvent[]
  total: number
  offset: number
  limit: number
  stats: {
    stored: number
    matched: number
    dropped: number
    retentionDays: number
    maxEntries: number
  }
  facets: {
    kinds: Array<{ value: string; count: number }>
    actors: Array<{ value: string; count: number }>
    workspaces: Array<{ value: string; count: number }>
    tools: Array<{ value: string; count: number }>
    reasonCodes: Array<{ value: string; count: number }>
  }
}

export interface AuditExportResult {
  format: 'csv' | 'json'
  filename: string
  mime: string
  content: string
  total: number
  exported: number
  truncated: boolean
}

export interface WorkspaceScope {
  restrict: boolean
  allowPlugins: string[]
  allowTools: string[]
  allowTags: string[]
}

export interface WorkspaceConflict {
  tool: string
  code: string
}

export interface WorkspacePreview {
  pinnedCount: number
  deniedCount: number
  eligibleCount: number
  seedCount?: number
  seedTokens: number
  allTokens: number
  savedRatio: number
  conflicts: WorkspaceConflict[]
  unmatched?: { plugins: string[]; tools: string[]; tags: string[] }
}

export interface WorkspaceSummary {
  index: string
  displayName: string
  pathTail: string
  hostId?: string
  configured: boolean
  mode: WorkspaceMode
  revision: number
  sessionCount: number
  pinnedCount: number
  deniedCount: number
  pendingSuggestions: number
  /** v1.17：匹配到的 DSH 宿主工作区元数据。 */
  hostWorkspace?: HostWorkspaceMeta
}

/** v1.17：GET /workspaces 响应形状（兼容旧响应的 hostSync 缺失）。 */
export interface WorkspaceListResponse {
  workspaces?: WorkspaceSummary[]
  hostSync?: HostWorkspaceSyncInfo
}

export interface WorkspaceDetailTool {
  name: string
  pluginId: string | null
  managed: boolean
  available: boolean
  tokens: number | null
  tags: string[]
  state: ToolState
  eligibleByScope: boolean
  /** v1.20：服务端 resolveBase 最终常驻集成员（含内部工具与 progressive 自动核心），供本地预览同构。 */
  baseCandidate?: boolean
  /** v1.20：未纳管工具在 progressive 模式下由动态推断纳管（标签/关键词/风险推断）。 */
  inferred?: boolean
  /** v1.11：与后端 resolveBase 同构预览（manual 不得作为 hint 常驻候选）。 */
  unlockPolicy?: 'auto' | 'manual'
  callsInWindow: number
  sessionsInWindow: number
  suggestion?: { calls: number; sessions: number }
}

export interface WorkspaceDetail extends WorkspaceSummary {
  tools: WorkspaceDetailTool[]
  scope?: WorkspaceScope
  /** v1.10：档案实际保存的 scope/pinned/denied（inherit 模式也保留），用于无丢失回显与保存。 */
  saved?: { scope: WorkspaceScope; pinned: string[]; denied: string[] }
  autoPull: {
    mode: AutoPullMode
    effective: {
      minCalls: number
      minSessions: number
      windowDays: number
      cooldownDays: number
      maxPerWeek: number
      idleDemoteDays?: number
    }
  }
  preview: WorkspacePreview
}

export interface WorkspacePatch {
  displayName?: string
  mode?: WorkspaceMode
  scope?: WorkspaceScope
  pinned?: string[]
  denied?: string[]
  autoPull?: { mode?: AutoPullMode }
  clearSuppressed?: boolean
}

export interface ConfigEnvelope {
  revision: number
  config: Record<string, unknown>
  /** v1.16：宿主 configEditor 能力探测结果（缺失时仅运行时生效）。 */
  persistence?: { supported: boolean }
}

export interface ConfigUpdateResult {
  revision: number
  config: Record<string, unknown>
  warnings?: string[]
  persistence?: { supported?: boolean; persisted: boolean; reason?: string }
}

/** v1.28：诊断可观测 DTO（与 src/contracts.ts DiagnosticsSnapshot 对齐，字段只增不减）。 */
export interface DiagnosticsError {
  scope: string
  code?: string
  count: number
  lastAt: number
  summary: string
}

export interface StepSummary {
  step: number
  at: number
  changed: boolean
  visible: number
  tokens: number
  fingerprint: string
  added: number
  removed: number
  blocked: number
  candidates: number
  workspace?: string
}

export type DiagnosticsLogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface DiagnosticsLogEntry {
  at: number
  level: DiagnosticsLogLevel
  event: string
  fields?: Record<string, string | number | boolean>
  suppressed?: number
}

export interface DiagnosticsSnapshot {
  version: string
  apiVersion: string
  now: number
  metrics: Record<string, number>
  errors: DiagnosticsError[]
  steps: {
    stats: {
      recorded: number
      changes: number
      churnWarnings: number
      buffered: number
      max: number
      threshold: number
      windowChanges: number
    }
    recent: StepSummary[]
  }
  logs: DiagnosticsLogEntry[]
  logStats: {
    emitted: number
    suppressed: number
    dropped: number
    byLevel: Record<DiagnosticsLogLevel, number>
  }
  persistence?: {
    writes: number
    writeFailures: number
    coalesced: number
    lastWriteMs: number
    bytes: number
  }
}
