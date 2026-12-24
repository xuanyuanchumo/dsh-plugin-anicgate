/**
 * v1.32：持久化状态编解码/清洗纯函数域（从 storage/state-store.ts 拆分）。
 * 负责常量与快照/状态接口、SessionSnapshot 构造与校验、审计事件/池缓存清洗、checksum 计算与状态文件解析；
 * 不触碰文件系统；StateStore 的加载/写盘/防抖/清理仍位于 state-store.ts，并经兼容再导出暴露公开 API。
 */
import type { AuditEvent } from '../contracts.js';
import type { SessionState } from '../model/types.js';
import type { PoolCacheSnapshot } from '../pool/pool.js';
export declare const STATE_FILE = "gateway-state.json";
export declare const STATE_BACKUP_FILE = "gateway-state.json.bak";
export declare const STATE_SCHEMA_VERSION: 1;
export declare const MAX_STATE_BYTES: number;
export declare const MAX_AUDIT_EVENTS = 20000;
export declare const MAX_LOAD_SESSIONS = 8192;
export declare const STALE_TMP_MS: number;
export declare const TMP_PREFIX = ".gateway-state.";
export declare const ADAPTIVE_DEBOUNCE_MAX_MS = 5000;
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
export interface StateFileEnvelope {
    schemaVersion: 1;
    updatedAt: number;
    checksum: string;
    data: PersistedStateData;
}
export declare function sessionToSnapshot(state: SessionState, callCounts: Map<string, number> | undefined, updatedAt: number): SessionSnapshot;
export declare function isValidSessionSnapshot(v: unknown, now: number, ttlMs: number): v is SessionSnapshot;
/** v1.26：白名单投影，剥离未知字段并限制数组/计数字段，防止状态文件携带冗余数据进入内存。 */
export declare function sanitizeSessionSnapshot(v: unknown, now: number, ttlMs: number): SessionSnapshot | null;
/** 内容指纹（忽略 updatedAt）：用于跳过仅时间戳变化的重复快照写盘。 */
export declare function snapshotDigest(s: SessionSnapshot): string;
export declare function checksumOf(schemaVersion: number, updatedAt: number, data: unknown): string;
export declare function parseStateFile(text: string, now: number, ttlMs: number): PersistedStateData | null;
