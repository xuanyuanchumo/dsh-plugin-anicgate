/**
 * v1.32：宿主插件目录纯规范化/清洗域（从 host/plugin-catalog.ts 拆分）。
 * 承载目录记录上限常量、本地化文本/图标清洗、各来源（inventory/bundles/loader）快照聚合、
 * 目录二次防御 sanitize 与空目录构造；全部为无 IO 的纯函数，不直接访问宿主服务。
 */
import type { LocalizedPluginText, PoolPluginOrigin, PoolPluginPhase } from '../contracts.js';
import { type HostLoaderLike } from './plugin-owners.js';
export interface HostPluginCatalogRecord {
    pluginId: string;
    title: LocalizedPluginText;
    description?: LocalizedPluginText;
    version?: string;
    icon?: string;
    enabled: boolean;
    phase: PoolPluginPhase;
    origin: PoolPluginOrigin;
    installed: boolean;
    presets?: string[];
}
export interface HostPluginCatalog {
    supported: boolean;
    sources: string[];
    capturedAt: number;
    totalHostPlugins: number;
    activeHostPlugins: number;
    installedHostPlugins: number;
    plugins: HostPluginCatalogRecord[];
}
export declare const MAX_CATALOG_RECORDS = 600;
export declare const DEFAULT_TIMEOUT_MS = 3000;
/** 解析宿主 LocalizedText 或普通字符串；仅保留 zh/en，未知对象取首个非空字符串。 */
export declare function readLocalizedPluginText(raw: unknown, max: number): LocalizedPluginText | undefined;
/** 限制图标为白名单 base64 data URL，拒绝 HTML/SVG 文本、脚本 URL 与超大负载。 */
export declare function sanitizePluginIcon(raw: unknown): string | undefined;
export interface MutableRecord {
    pluginId: string;
    title?: LocalizedPluginText;
    description?: LocalizedPluginText;
    version?: string;
    icon?: string;
    enabledTrue: boolean;
    enabledFalseSeen: boolean;
    phases: Set<Exclude<PoolPluginPhase, null>>;
    official: boolean;
    bundleInstalled: boolean;
    presetSeen: boolean;
    presets: string[];
}
export declare function ensureRecord(map: Map<string, MutableRecord>, moduleName: unknown, isOfficial: boolean): MutableRecord | null;
export declare function applyInventorySnapshot(records: Map<string, MutableRecord>, snapshot: unknown): boolean;
export declare function applyBundles(records: Map<string, MutableRecord>, bundles: unknown): boolean;
export declare function applyLoaderEntries(records: Map<string, MutableRecord>, loader: HostLoaderLike): boolean;
/** 二次防御：任何进入核心状态的目录快照都重新裁剪、白名单校验并去重（不信任上游对象）。 */
export declare function sanitizeHostPluginCatalog(raw: unknown): HostPluginCatalog;
/** 空目录（旧宿主或未采集前使用）。 */
export declare function emptyHostPluginCatalog(capturedAt?: number): HostPluginCatalog;
