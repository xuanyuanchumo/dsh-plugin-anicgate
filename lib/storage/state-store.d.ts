import type { AuditEvent } from '../contracts.js';
import type { SessionState } from '../model/types.js';
import type { PoolCacheSnapshot } from '../pool/pool.js';
/** v1.25：插件状态持久化（会话快照 / 工具池元数据缓存 / 审计事件），单一原子 JSON 文件 + .bak。 */
export declare const STATE_FILE = "gateway-state.json";
export declare const STATE_BACKUP_FILE = "gateway-state.json.bak";
export declare const STATE_SCHEMA_VERSION: 1;
export declare const MAX_STATE_BYTES: number;
export interface SessionSnapshot {
    agentId: string;
    updatedAt: number;
    startedAt: number;
    baseSet: string[];
    activeSet: string[];
    suspended: string[];
    denied: string[];
    feedbackQueue: string[];
    promotedTools: string[];
    deactivated: string[];
    manualActivated: string[];
    feedbackActivated: string[];
    workspaceKey: string | null;
    workspaceRevision: number;
    pinnedSnapshot: string[];
    steps: number;
    lastStepKey: string | null;
    appliedNames: string[] | null;
    appliedFingerprint: string | null;
    cooldownRemaining: number;
    cacheHitStreak: number;
    fingerprintChanges: number;
    effectiveToolBudget: number;
    effectiveTokenBudget: number;
    adapterMode: string | null;
    callCounts: Array<[string, number]>;
}
export interface PersistedStateData {
    sessions: SessionSnapshot[];
    poolCache: PoolCacheSnapshot | null;
    audit: AuditEvent[];
}
export interface StateLoadResult {
    loaded: boolean;
    degraded: 'none' | 'backup' | 'reset';
    sessions: number;
}
export interface StateStoreStats {
    writes: number;
    writeFailures: number;
    coalesced: number;
    lastWriteMs: number;
    bytes: number;
}
export declare function sessionToSnapshot(state: SessionState, callCounts: Map<string, number> | undefined, updatedAt: number): SessionSnapshot;
export declare function isValidSessionSnapshot(v: unknown, now: number, ttlMs: number): v is SessionSnapshot;
/** v1.26：白名单投影，剥离未知字段并限制数组/计数字段，防止状态文件携带冗余数据进入内存。 */
export declare function sanitizeSessionSnapshot(v: unknown, now: number, ttlMs: number): SessionSnapshot | null;
export declare class StateStore {
    private readonly opts;
    private loaded;
    private loadPromise;
    private loadResult;
    private sessions;
    private sessionDigests;
    private poolCache;
    private audit;
    private auditProvider;
    private dirty;
    private timer;
    private flushing;
    private mainKnownValid;
    private lastWriteMs;
    private statsData;
    constructor(opts: {
        dir: string;
        now: () => number;
        debounceMs: () => number;
        ttlMs: () => number;
        maxSnapshots: () => number;
        /** v1.27：写盘失败通知（错误观测接线；回调抛错不影响重试）。 */
        onWriteFailed?: (failures: number) => void;
    });
    get enabledDir(): string;
    load(): Promise<StateLoadResult>;
    private doLoad;
    private cleanupStaleTmp;
    loadResultInfo(): StateLoadResult;
    stats(): StateStoreStats;
    getSession(agentId: string): SessionSnapshot | undefined;
    putSession(snapshot: SessionSnapshot): boolean;
    deleteSession(agentId: string): void;
    private pruneSnapshots;
    setPoolCache(cache: PoolCacheSnapshot | null): void;
    getPoolCache(): PoolCacheSnapshot | null;
    setAudit(events: readonly AuditEvent[]): void;
    /** v1.25：按需拉取审计事件（避免每次审计 push 都复制整表）；空 provider 表示不持久化审计。 */
    setAuditProvider(provider: (() => AuditEvent[]) | null): void;
    /** 标记状态为脏并安排防抖落盘（owner 已完成内存态同步时调用）。 */
    touch(): void;
    getAudit(): AuditEvent[];
    private markDirty;
    private schedule;
    private buildData;
    flush(): Promise<void>;
    private drainFlush;
    private write;
}
