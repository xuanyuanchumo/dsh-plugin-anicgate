import type { AuditEvent } from '../contracts.js';
import type { PoolCacheSnapshot } from '../pool/pool.js';
/** v1.25：插件状态持久化（会话快照 / 工具池元数据缓存 / 审计事件），单一原子 JSON 文件 + .bak。 */
import { type SessionSnapshot, type StateLoadResult, type StateStoreStats } from './state-codec.js';
export { MAX_STATE_BYTES, STATE_BACKUP_FILE, STATE_FILE, STATE_SCHEMA_VERSION, isValidSessionSnapshot, sanitizeSessionSnapshot, sessionToSnapshot, type PersistedStateData, type SessionSnapshot, type StateLoadResult, type StateStoreStats, } from './state-codec.js';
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
