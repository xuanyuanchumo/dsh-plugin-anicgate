/**
 * v1.31：工具声明/可用性校验、宿主工具定义与关键词构建（从 pool/pool.ts 拆分的纯函数域）。
 * 不含池状态、缓存或定时器；PoolRegistry 导入复用这些校验与派生函数。
 */
import type { ToolAvailability, ToolManifest } from '../contracts.js';
import type { Config } from '../config.js';
export declare const TAG_RE: RegExp;
export declare const UNATTRIBUTED_AVAIL_TTL_MS = 500;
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
/** 关键词并集：nameTokens → (manifest.keywords 或未纳管推断词) → config.toolKeywords（上限 32）。 */
export declare function buildKeywords(name: string, manifest: ToolManifest | null, cfg: Config, derived?: readonly string[]): string[];
