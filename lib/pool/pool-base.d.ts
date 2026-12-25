import type { AuditEvent, ToolManifest } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot, ToolRecord } from '../model/types.js';
import { TtlLruCache } from '../shared/lru.js';
import { type HostToolDef } from './tool-def.js';
export { buildKeywords, normalizeKeyword, validateAvailability, validateManifest, type AvailabilityResult, type HostToolDef, type ManifestResult, } from './tool-def.js';
export interface PoolOptions {
    now: () => number;
    onAudit?: (event: Omit<AuditEvent, 'ts'>) => void;
    /** v1.25：元数据缓存变化时通知 owner 防抖落盘。 */
    onCacheDirty?: () => void;
}
/** v1.25：池元数据缓存条目（可序列化到 gateway-state.json）。 */
export interface PoolDerivedCacheEntry {
    name: string;
    key: string;
    tags: string[];
    keywords: string[];
}
export interface PoolCacheSnapshot {
    synonymsKey: string;
    derived: PoolDerivedCacheEntry[];
    tokens: Array<[string, number]>;
}
interface PendingEntry {
    manifest: ToolManifest;
    ts: number;
}
interface PendingAvailability {
    report: NonNullable<ToolRecord['availability']>;
    at: number;
    /** 是否已归属到已声明插件（未归属上报仅缓冲 500ms，等待紧邻的 declare） */
    attributed: boolean;
    pluginId: string | null;
}
export declare const PENDING_TTL_MS = 60000;
export declare function sanitizeHostTags(tags: unknown): string[];
export declare function sameStrings(a: readonly string[], b: readonly string[]): boolean;
/**
 * 工具池：宿主定义 + 插件声明 + 可用性上报 → 不可变快照。
 * 不调用任何宿主修改 API；重建失败保留旧快照（由调用方捕获）。
 */
export declare abstract class PoolRegistryBase {
    protected abstract buildSnapshot(version: number): PoolSnapshot;
    protected abstract expirePending(name: string): void;
    protected abstract refresh(): PoolSnapshot;
    abstract rebuild(defs: readonly HostToolDef[]): PoolSnapshot;
    protected abstract rebindKeywords(rec: ToolRecord): void;
    protected abstract replaceRecord(rec: ToolRecord, patch: Partial<Omit<ToolRecord, 'name' | 'registrationOrder' | 'firstSeenAt'>>): void;
    protected readonly opts: PoolOptions;
    protected cfg: Config;
    protected records: Map<string, ToolRecord>;
    protected pending: Map<string, PendingEntry>;
    protected pendingAvailability: Map<string, PendingAvailability>;
    protected hostTags: Map<string, string[]>;
    protected pluginVersions: Map<string, string>;
    protected highWater: Map<string, number>;
    protected overflow: number;
    protected overflowNames: string[];
    protected capacity: number | null;
    protected capacityExpanded: boolean;
    /** v1.20：网关自身注册的内部工具名（始终常驻，不占 maxBaseTools 配额）。 */
    protected internalNames: Set<string>;
    /** v1.24：宿主官方插件 id 集合（来自动态插件目录；驱动官方核心自动注入）。 */
    protected officialPlugins: Set<string>;
    /** v1.25：未纳管工具动态元数据缓存（O(1) TTL-LRU，取代无界 Map；可持久化）。 */
    protected derivedCache: TtlLruCache<string, {
        key: string;
        tags: string[];
        keywords: string[];
    }>;
    /** v1.25：工具定义摘要 → token 估算缓存（defDigest 稳定键，跨重建/重启复用）。 */
    protected tokenCache: TtlLruCache<string, number>;
    protected synonymsKey: string;
    protected version: number;
    protected snapshot: PoolSnapshot;
    protected lastDefs: HostToolDef[];
    /** v1.26：批量上报/撤销期间合并 refresh，避免 N 次 O(N log N) 快照重建（N² 退化）。 */
    protected batchDepth: number;
    protected batchRefresh: boolean;
    constructor(cfg: Config, opts: PoolOptions);
    /** v1.25：从持久化状态恢复池元数据/token 缓存（同义词表不一致时丢弃派生缓存）。 */
    loadCache(snapshot: PoolCacheSnapshot | null | undefined): void;
    /** v1.25：导出可持久化缓存快照（有界，由 LRU 容量控制）。 */
    exportCache(): PoolCacheSnapshot;
    cacheStats(): NonNullable<PoolSnapshot['cache']>;
    protected rescheduleCache(): void;
    protected markCacheDirty(): void;
    /** v1.26：批量变更期间只标记，批次结束时统一重建一次快照。 */
    protected requestRefresh(): void;
    setConfig(cfg: Config): void;
    /** v1.20：同步网关内部工具名集合（状态/发现工具注册或注销后调用）。 */
    setInternalTools(names: readonly string[]): void;
    /** v1.24：更新宿主官方插件 id 集合；变化时按最近定义重建，使官方标记立即反映到池快照。 */
    setOfficialPlugins(pluginIds: Iterable<string>): void;
    protected isOfficialTool(def: HostToolDef, pluginId: string | null): boolean;
    /** 未纳管工具动态元数据（带 TTL-LRU 缓存；仅依赖名称/描述/宿主标签/同义词表）。 */
    protected derivedFor(name: string, description: string, hostTags: readonly string[]): {
        tags: string[];
        keywords: string[];
    };
    current(): PoolSnapshot;
}
