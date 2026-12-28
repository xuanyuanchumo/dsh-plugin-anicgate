/**
 * 配置范围与实体上限的单一事实来源（v1.25，纯常量、零依赖）。
 * - 服务端 `src/config.ts` 校验与客户端 `src/client/pages/Config.ts` 表单 min/max 共用本表，杜绝两端漂移；
 * - v1.25：工具相关列表上限改为「动态扩容 + 高安全护栏」：运行期按当前池规模自动扩容（见动态极限函数），
 *   常量仅作为存储/内存保护的最终护栏，避免 310+ 工具宿主被 64/128/256 等旧固定上限截断；
 * - `PROFILE_MAX_PINNED` / `PROFILE_MAX_DENIED` 仅作为持久化校验的最终护栏，不再直接等于生效上限；
 * - v1.41：baseTools / promoted / callCounts / feedbackQueue 统一纳入「配置值作软下限、按需求或池规模
 *   自动扩容、4096 最终护栏」模型，避免显式 baseTools 被默认 24 截断及高频工具反馈候选被固定上限拒绝。
 */
export declare const PROFILE_MAX_PINNED = 4096;
export declare const PROFILE_MAX_DENIED = 4096;
export declare const PROFILE_MAX_SUPPRESSED = 512;
export declare const PROFILE_MAX_SUGGESTIONS = 128;
export declare const PROFILE_MAX_STRIKES = 8;
export declare const SCOPE_MAX_PLUGINS = 512;
export declare const SCOPE_MAX_TOOLS = 4096;
export declare const SCOPE_MAX_TAGS = 256;
/** 手动禁用集合最终护栏；运行期按当前工具池规模自动扩容。 */
export declare const SESSION_MAX_DENIED = 4096;
export declare const CONFIG_LIMITS: {
    readonly baseToolsMax: 100;
    /** 0 = 不设上限（默认）；正数 = 软容量下限，实际容量自动扩容到当前工具数，永不截断。 */
    readonly maxPoolTools: {
        readonly min: 0;
        readonly max: 100000;
    };
    readonly maxBaseTools: {
        readonly min: 0;
        readonly max: 100;
    };
    readonly maxActiveTools: {
        readonly min: 1;
        readonly max: 200;
    };
    readonly maxActiveTokens: {
        readonly min: 500;
        readonly max: 100000;
    };
    readonly maxUnlockPerStep: {
        readonly min: 1;
        readonly max: 10;
    };
    readonly tokenWarnRatio: {
        readonly min: 0.5;
        readonly max: 1;
    };
    /** v1.22：会话内工具调用次数达到阈值后自动晋升为基础常驻工具。 */
    readonly promoteAfterCalls: {
        readonly min: 2;
        readonly max: 50;
    };
    /** v1.22：动态预算相对当前基础集的保留余量比例（工具数次余量至少 4 个、Token 余量至少 1200）。 */
    readonly dynamicBudgetReserveRatio: {
        readonly min: 0.1;
        readonly max: 2;
    };
    readonly autoUnlockThreshold: {
        readonly min: 0.5;
        readonly max: 1;
    };
    readonly unlockCooldownSteps: {
        readonly min: 0;
        readonly max: 10;
    };
    readonly debounceMs: {
        readonly min: 50;
        readonly max: 2000;
    };
    readonly maxSessions: {
        readonly min: 8;
        readonly max: 1024;
    };
    readonly audit: {
        readonly retentionDays: {
            readonly min: 1;
            readonly max: 90;
        };
        readonly maxEntries: {
            readonly min: 100;
            readonly max: 10000;
        };
    };
    readonly metrics: {
        readonly stepBufferSize: {
            readonly min: 100;
            readonly max: 10000;
        };
        readonly churnWarnPer20Steps: {
            readonly min: 1;
            readonly max: 20;
        };
    };
    /** v1.28：本地状态持久化范围（服务端校验与面板表单共用单一事实来源）。 */
    readonly persistence: {
        readonly sessionTtlHours: {
            readonly min: 1;
            readonly max: 720;
        };
        readonly maxSessionSnapshots: {
            readonly min: 16;
            readonly max: 4096;
        };
        readonly flushDebounceMs: {
            readonly min: 50;
            readonly max: 5000;
        };
    };
    readonly workspace: {
        readonly maxWorkspaces: {
            readonly min: 1;
            readonly max: 256;
        };
        readonly maxPinnedTools: {
            readonly min: 1;
            readonly max: 1024;
        };
        readonly maxDeniedTools: {
            readonly min: 16;
            readonly max: 4096;
        };
        readonly autoPull: {
            readonly minCalls: {
                readonly min: 1;
                readonly max: 50;
            };
            readonly minSessions: {
                readonly min: 2;
                readonly max: 20;
            };
            readonly windowDays: {
                readonly min: 7;
                readonly max: 30;
            };
            readonly cooldownDays: {
                readonly min: 1;
                readonly max: 30;
            };
            readonly maxPerWeek: {
                readonly min: 0;
                readonly max: 10;
            };
            /** 0 表示不启用闲置降级；正数须落在 14..90。 */
            readonly idleDemoteDays: {
                readonly min: 0;
                readonly max: 90;
                readonly minPositive: 14;
            };
        };
    };
};
export type LimitRange = {
    readonly min: number;
    readonly max: number;
};
/** v1.22：动态预算的最小保留余量（避免基础集很小时预算过紧）。 */
export declare const DYNAMIC_BUDGET_MIN_EXTRA_TOOLS = 4;
export declare const DYNAMIC_BUDGET_MIN_EXTRA_TOKENS = 1200;
/** v1.22：频率晋升后动态常驻集上限（防止调用噪声无限膨胀）。 */
export declare const SESSION_MAX_PROMOTED = 16;
/** v1.22：会话内工具调用计数表容量上限（LRU 淘汰最旧项）。 */
export declare const SESSION_MAX_CALL_COUNTS = 128;
/**
 * v1.25 动态容量模型（数学定义见 docs 研究文档）：
 *   C(cfg, N) = min(HARD, max(cfg, N))
 * 其中 N 为当前已登记工具池规模；配置值仅作为软下限，工具增加时容量单调扩展、永不截断。
 */
export declare function effectivePinnedLimit(configured: number, poolSize: number): number;
export declare function effectiveDeniedLimit(configured: number, poolSize: number): number;
export declare function effectiveProfileTextBytesLimit(): number;
export declare function effectiveScopeToolsLimit(poolSize: number): number;
export declare function effectiveSessionDeniedLimit(poolSize: number): number;
/** v1.38：会话级最小工具集覆盖的最终护栏与分页上限（服务端校验/存储与客户端共用）。 */
export declare const SESSION_OVERRIDE_MAX_ADDED = 512;
export declare const SESSION_OVERRIDE_MAX_REMOVED = 512;
export declare const SESSION_OVERRIDE_MAX_TOTAL = 1024;
export declare const SESSION_OVERRIDE_MAX_ENTRIES = 512;
export declare const SESSION_TOOL_DETAIL_MAX = 2048;
export declare const WORKSPACE_SESSIONS_PAGE_DEFAULT = 20;
export declare const WORKSPACE_SESSIONS_PAGE_MAX = 200;
/** 工具池有效容量：0=不限；正数=软下限，按观测工具数自动扩容；overflow 恒为 0。 */
export declare function effectivePoolCapacity(configured: number, observed: number): number | null;
/** v1.41：通用工具相关动态配额最终护栏（防内存/持久化滥用，不是准入预算）。 */
export declare const EFFECTIVE_TOOL_QUOTA_HARD = 4096;
/**
 * v1.41 动态配额模型：配置值仅作软下限，容量随当前实际需求单调扩展：
 *   E(configured, demand) = min(HARD, max(configured, demand))
 * - baseTools：至少容纳用户显式配置的基础工具，避免默认 24 截断用户添加的高频工具；
 * - promoted/callCounts/feedbackQueue：随当前工具池规模 N 自动扩容，避免 310+ 工具宿主被旧固定上限截断。
 */
export declare function effectiveBaseToolsLimit(configured: number, explicitCount: number): number;
export declare function effectiveSessionPromotedLimit(poolSize: number): number;
export declare function effectiveSessionCallCountLimit(poolSize: number): number;
export declare function effectiveFeedbackQueueLimit(poolSize: number): number;
