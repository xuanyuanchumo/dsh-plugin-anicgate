/**
 * 配置范围与实体上限的单一事实来源（v1.8，纯常量、零依赖）。
 * - 服务端 `src/config.ts` 校验与客户端 `src/client/pages/Config.ts` 表单 min/max 共用本表，杜绝两端漂移；
 * - `PROFILE_MAX_PINNED` / `PROFILE_MAX_DENIED` 为工作空间档案列表的硬上限（与 `maxPinnedTools` / `maxDeniedTools` 配置上限取 min）。
 */
export const PROFILE_MAX_PINNED = 64
export const PROFILE_MAX_DENIED = 256
/** v1.10：档案内部数组与 scope 列表硬上限（服务端校验、存储校验、客户端草稿限制共用）。 */
export const PROFILE_MAX_SUPPRESSED = 128
export const PROFILE_MAX_SUGGESTIONS = 32
export const PROFILE_MAX_STRIKES = 8
export const SCOPE_MAX_PLUGINS = 64
export const SCOPE_MAX_TOOLS = 128
export const SCOPE_MAX_TAGS = 64
/** v1.10：手动禁用集合硬上限（与会话状态及 docs 04 一致）。 */
export const SESSION_MAX_DENIED = 64

export const CONFIG_LIMITS = {
  baseToolsMax: 100,
  maxPoolTools: { min: 1, max: 2000 },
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
  maxSessions: { min: 8, max: 256 },
  audit: {
    retentionDays: { min: 1, max: 90 },
    maxEntries: { min: 100, max: 10000 },
  },
  metrics: {
    stepBufferSize: { min: 100, max: 10000 },
    churnWarnPer20Steps: { min: 1, max: 20 },
  },
  workspace: {
    maxWorkspaces: { min: 1, max: 128 },
    maxPinnedTools: { min: 1, max: 64 },
    maxDeniedTools: { min: 16, max: 512 },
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
