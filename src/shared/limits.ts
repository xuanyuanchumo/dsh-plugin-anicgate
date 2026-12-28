/**
 * 配置范围与实体上限的单一事实来源（v1.25，纯常量、零依赖）。
 * - 服务端 `src/config.ts` 校验与客户端 `src/client/pages/Config.ts` 表单 min/max 共用本表，杜绝两端漂移；
 * - v1.25：工具相关列表上限改为「动态扩容 + 高安全护栏」：运行期按当前池规模自动扩容（见动态极限函数），
 *   常量仅作为存储/内存保护的最终护栏，避免 310+ 工具宿主被 64/128/256 等旧固定上限截断；
 * - `PROFILE_MAX_PINNED` / `PROFILE_MAX_DENIED` 仅作为持久化校验的最终护栏，不再直接等于生效上限；
 * - v1.41：baseTools / promoted / callCounts / feedbackQueue 统一纳入「配置值作软下限、按需求或池规模
 *   自动扩容、4096 最终护栏」模型，避免显式 baseTools 被默认 24 截断及高频工具反馈候选被固定上限拒绝。
 */
export const PROFILE_MAX_PINNED = 4096
export const PROFILE_MAX_DENIED = 4096
export const PROFILE_MAX_SUPPRESSED = 512
export const PROFILE_MAX_SUGGESTIONS = 128
export const PROFILE_MAX_STRIKES = 8
export const SCOPE_MAX_PLUGINS = 512
export const SCOPE_MAX_TOOLS = 4096
export const SCOPE_MAX_TAGS = 256
/** 手动禁用集合最终护栏；运行期按当前工具池规模自动扩容。 */
export const SESSION_MAX_DENIED = 4096

export const CONFIG_LIMITS = {
  baseToolsMax: 100,
  /** 0 = 不设上限（默认）；正数 = 软容量下限，实际容量自动扩容到当前工具数，永不截断。 */
  maxPoolTools: { min: 0, max: 100000 },
  maxBaseTools: { min: 0, max: 100 },
  maxActiveTools: { min: 1, max: 200 },
  maxActiveTokens: { min: 500, max: 100000 },
  maxUnlockPerStep: { min: 1, max: 10 },
  tokenWarnRatio: { min: 0.5, max: 1 },
  /** v1.22：会话内工具调用次数达到阈值后自动晋升为基础常驻工具。 */
  promoteAfterCalls: { min: 2, max: 50 },
  /** v1.22：动态预算相对当前基础集的保留余量比例（工具数次余量至少 4 个、Token 余量至少 1200）。 */
  dynamicBudgetReserveRatio: { min: 0.1, max: 2 },
  autoUnlockThreshold: { min: 0.5, max: 1 },
  unlockCooldownSteps: { min: 0, max: 10 },
  debounceMs: { min: 50, max: 2000 },
  maxSessions: { min: 8, max: 1024 },
  audit: {
    retentionDays: { min: 1, max: 90 },
    maxEntries: { min: 100, max: 10000 },
  },
  metrics: {
    stepBufferSize: { min: 100, max: 10000 },
    churnWarnPer20Steps: { min: 1, max: 20 },
  },
  /** v1.28：本地状态持久化范围（服务端校验与面板表单共用单一事实来源）。 */
  persistence: {
    sessionTtlHours: { min: 1, max: 720 },
    maxSessionSnapshots: { min: 16, max: 4096 },
    flushDebounceMs: { min: 50, max: 5000 },
  },
  workspace: {
    maxWorkspaces: { min: 1, max: 256 },
    maxPinnedTools: { min: 1, max: 1024 },
    maxDeniedTools: { min: 16, max: 4096 },
    autoPull: {
      minCalls: { min: 1, max: 50 },
      minSessions: { min: 2, max: 20 },
      windowDays: { min: 7, max: 30 },
      cooldownDays: { min: 1, max: 30 },
      maxPerWeek: { min: 0, max: 10 },
      /** 0 表示不启用闲置降级；正数须落在 14..90。 */
      idleDemoteDays: { min: 0, max: 90, minPositive: 14 },
    },
  },
} as const

export type LimitRange = { readonly min: number; readonly max: number }

/** v1.22：动态预算的最小保留余量（避免基础集很小时预算过紧）。 */
export const DYNAMIC_BUDGET_MIN_EXTRA_TOOLS = 4
export const DYNAMIC_BUDGET_MIN_EXTRA_TOKENS = 1200
/** v1.22：频率晋升后动态常驻集上限（防止调用噪声无限膨胀）。 */
export const SESSION_MAX_PROMOTED = 16
/** v1.22：会话内工具调用计数表容量上限（LRU 淘汰最旧项）。 */
export const SESSION_MAX_CALL_COUNTS = 128

/**
 * v1.25 动态容量模型（数学定义见 docs 研究文档）：
 *   C(cfg, N) = min(HARD, max(cfg, N))
 * 其中 N 为当前已登记工具池规模；配置值仅作为软下限，工具增加时容量单调扩展、永不截断。
 */
export function effectivePinnedLimit(configured: number, poolSize: number): number {
  return Math.min(PROFILE_MAX_PINNED, Math.max(1, configured, poolSize))
}

export function effectiveDeniedLimit(configured: number, poolSize: number): number {
  return Math.min(PROFILE_MAX_DENIED, Math.max(16, configured, poolSize))
}

export function effectiveProfileTextBytesLimit(): number {
  return 262_144
}

export function effectiveScopeToolsLimit(poolSize: number): number {
  return Math.max(SCOPE_MAX_TOOLS, poolSize)
}

export function effectiveSessionDeniedLimit(poolSize: number): number {
  return Math.max(SESSION_MAX_DENIED, poolSize)
}

/** v1.38：会话级最小工具集覆盖的最终护栏与分页上限（服务端校验/存储与客户端共用）。 */
export const SESSION_OVERRIDE_MAX_ADDED = 512
export const SESSION_OVERRIDE_MAX_REMOVED = 512
export const SESSION_OVERRIDE_MAX_TOTAL = 1024
export const SESSION_OVERRIDE_MAX_ENTRIES = 512
export const SESSION_TOOL_DETAIL_MAX = 2048
export const WORKSPACE_SESSIONS_PAGE_DEFAULT = 20
export const WORKSPACE_SESSIONS_PAGE_MAX = 200

/** 工具池有效容量：0=不限；正数=软下限，按观测工具数自动扩容；overflow 恒为 0。 */
export function effectivePoolCapacity(configured: number, observed: number): number | null {
  if (configured <= 0) return null
  return Math.max(configured, observed)
}

/** v1.41：通用工具相关动态配额最终护栏（防内存/持久化滥用，不是准入预算）。 */
export const EFFECTIVE_TOOL_QUOTA_HARD = 4096

function quotaSize(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

/**
 * v1.41 动态配额模型：配置值仅作软下限，容量随当前实际需求单调扩展：
 *   E(configured, demand) = min(HARD, max(configured, demand))
 * - baseTools：至少容纳用户显式配置的基础工具，避免默认 24 截断用户添加的高频工具；
 * - promoted/callCounts/feedbackQueue：随当前工具池规模 N 自动扩容，避免 310+ 工具宿主被旧固定上限截断。
 */
export function effectiveBaseToolsLimit(configured: number, explicitCount: number): number {
  const configuredSize = quotaSize(configured)
  // 0 表示显式关闭非内部基础注入（保留旧语义）；正数作为软下限，至少容纳用户显式 baseTools。
  if (configuredSize <= 0) return 0
  return Math.min(EFFECTIVE_TOOL_QUOTA_HARD, Math.max(configuredSize, quotaSize(explicitCount)))
}

export function effectiveSessionPromotedLimit(poolSize: number): number {
  return Math.min(EFFECTIVE_TOOL_QUOTA_HARD, Math.max(SESSION_MAX_PROMOTED, quotaSize(poolSize)))
}

export function effectiveSessionCallCountLimit(poolSize: number): number {
  return Math.min(EFFECTIVE_TOOL_QUOTA_HARD, Math.max(SESSION_MAX_CALL_COUNTS, quotaSize(poolSize)))
}

export function effectiveFeedbackQueueLimit(poolSize: number): number {
  return Math.min(EFFECTIVE_TOOL_QUOTA_HARD, Math.max(64, quotaSize(poolSize)))
}
