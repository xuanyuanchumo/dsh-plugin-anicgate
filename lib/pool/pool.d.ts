import type { AuditEvent, ToolAvailability, ToolManifest } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
export interface ManifestResult {
    ok: boolean;
    code?: 'GW-E-101' | 'GW-E-102' | 'GW-E-103';
    reason?: string;
    manifest?: ToolManifest;
    /** 非阻断告警（如 B-04 冲突、非法 keyword 丢弃）。 */
    warnings: string[];
}
export declare function normalizeKeyword(raw: string): string | null;
/** 独立校验函数：白名单复制、4 KB 上限、keywords 规则（04 §2）。 */
export declare function validateManifest(input: unknown): ManifestResult;
export interface AvailabilityResult {
    ok: boolean;
    code?: 'GW-E-101';
    report?: ToolAvailability;
}
export declare function validateAvailability(input: unknown): AvailabilityResult;
export interface HostToolDef {
    name: string;
    description?: string;
    parameters?: unknown;
    tags?: string[];
    pluginId?: string | null;
    /** v1.18：宿主 ToolDefinition 显式声明的 pluginId（用于覆盖优先级判断，不写入池记录）。 */
    explicitPluginId?: string | null;
    /** v1.8：ToolDefinition.guidance 解析后的文本（不可读为 null）。 */
    guidance?: string | null;
    /** v1.8：宿主声明了 guidance 但 text 无法读取（仅观测指标）。 */
    guidanceUnreadable?: boolean;
    /** v1.8：ToolDefinition.deferLoading === true（仅观测，不改变策略）。 */
    deferLoading?: boolean;
    /** v1.24：宿主官方插件来源（由插件目录/采集提示动态注入；不维护静态工具名表）。 */
    official?: boolean;
}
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
/** 关键词并集：nameTokens → (manifest.keywords 或未纳管推断词) → config.toolKeywords（上限 32）。 */
export declare function buildKeywords(name: string, manifest: ToolManifest | null, cfg: Config, derived?: readonly string[]): string[];
/**
 * 工具池：宿主定义 + 插件声明 + 可用性上报 → 不可变快照。
 * 不调用任何宿主修改 API；重建失败保留旧快照（由调用方捕获）。
 */
export declare class PoolRegistry {
    private readonly opts;
    private cfg;
    private records;
    private pending;
    private pendingAvailability;
    private hostTags;
    private pluginVersions;
    private highWater;
    private overflow;
    private overflowNames;
    private capacity;
    private capacityExpanded;
    /** v1.20：网关自身注册的内部工具名（始终常驻，不占 maxBaseTools 配额）。 */
    private internalNames;
    /** v1.24：宿主官方插件 id 集合（来自动态插件目录；驱动官方核心自动注入）。 */
    private officialPlugins;
    /** v1.25：未纳管工具动态元数据缓存（O(1) TTL-LRU，取代无界 Map；可持久化）。 */
    private derivedCache;
    /** v1.25：工具定义摘要 → token 估算缓存（defDigest 稳定键，跨重建/重启复用）。 */
    private tokenCache;
    private synonymsKey;
    private version;
    private snapshot;
    private lastDefs;
    /** v1.26：批量上报/撤销期间合并 refresh，避免 N 次 O(N log N) 快照重建（N² 退化）。 */
    private batchDepth;
    private batchRefresh;
    constructor(cfg: Config, opts: PoolOptions);
    /** v1.25：从持久化状态恢复池元数据/token 缓存（同义词表不一致时丢弃派生缓存）。 */
    loadCache(snapshot: PoolCacheSnapshot | null | undefined): void;
    /** v1.25：导出可持久化缓存快照（有界，由 LRU 容量控制）。 */
    exportCache(): PoolCacheSnapshot;
    cacheStats(): NonNullable<PoolSnapshot['cache']>;
    private rescheduleCache;
    private markCacheDirty;
    /** v1.26：批量变更期间只标记，批次结束时统一重建一次快照。 */
    private requestRefresh;
    setConfig(cfg: Config): void;
    /** v1.20：同步网关内部工具名集合（状态/发现工具注册或注销后调用）。 */
    setInternalTools(names: readonly string[]): void;
    /** v1.24：更新宿主官方插件 id 集合；变化时按最近定义重建，使官方标记立即反映到池快照。 */
    setOfficialPlugins(pluginIds: Iterable<string>): void;
    private isOfficialTool;
    /** 未纳管工具动态元数据（带 TTL-LRU 缓存；仅依赖名称/描述/宿主标签/同义词表）。 */
    private derivedFor;
    current(): PoolSnapshot;
    /** 由宿主工具定义重建池（同步、纯计算；异常由调用方兜底）。 */
    rebuild(defs: readonly HostToolDef[]): PoolSnapshot;
    /** 声明（可早于注册）；返回幂等撤销函数。 */
    declare(manifestInput: unknown): () => void;
    /** 某 plugin.id 已无任何声明时清理高水位/版本与未消费的挂起可用性（下次声明视为新一代）。 */
    private clearPluginIfUnused;
    /** 上报单工具可用性（按 plugin.id 维度高水位判定 revision）。 */
    reportAvailability(input: unknown): () => void;
    reportAvailabilityBatch(reports: unknown[]): () => void;
    /** 清理超时挂起声明（A2：60 s TTL）。 */
    sweepPending(): number;
    private expirePending;
    /** 测试/内部：当前是否有挂起声明。 */
    pendingCount(): number;
    private rebindKeywords;
    private replaceRecord;
    private refresh;
    /** 快照中的不可变 ToolRecord 副本：隔离内部可变记录，保证旧 PoolSnapshot 不被后续上报/重建改写。 */
    private snapshotRecord;
    private buildSnapshot;
}
export type { PoolSnapshot };
