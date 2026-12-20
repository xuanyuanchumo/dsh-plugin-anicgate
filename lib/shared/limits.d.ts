/**
 * 配置范围与实体上限的单一事实来源（v1.8，纯常量、零依赖）。
 * - 服务端 `src/config.ts` 校验与客户端 `src/client/pages/Config.ts` 表单 min/max 共用本表，杜绝两端漂移；
 * - `PROFILE_MAX_PINNED` / `PROFILE_MAX_DENIED` 为工作空间档案列表的硬上限（与 `maxPinnedTools` / `maxDeniedTools` 配置上限取 min）。
 */
export declare const PROFILE_MAX_PINNED = 64;
export declare const PROFILE_MAX_DENIED = 256;
/** v1.10：档案内部数组与 scope 列表硬上限（服务端校验、存储校验、客户端草稿限制共用）。 */
export declare const PROFILE_MAX_SUPPRESSED = 128;
export declare const PROFILE_MAX_SUGGESTIONS = 32;
export declare const PROFILE_MAX_STRIKES = 8;
export declare const SCOPE_MAX_PLUGINS = 64;
export declare const SCOPE_MAX_TOOLS = 128;
export declare const SCOPE_MAX_TAGS = 64;
/** v1.10：手动禁用集合硬上限（与会话状态及 docs 04 一致）。 */
export declare const SESSION_MAX_DENIED = 64;
export declare const CONFIG_LIMITS: {
    readonly baseToolsMax: 100;
    readonly maxPoolTools: {
        readonly min: 1;
        readonly max: 2000;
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
        readonly max: 256;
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
    readonly workspace: {
        readonly maxWorkspaces: {
            readonly min: 1;
            readonly max: 128;
        };
        readonly maxPinnedTools: {
            readonly min: 1;
            readonly max: 64;
        };
        readonly maxDeniedTools: {
            readonly min: 16;
            readonly max: 512;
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
