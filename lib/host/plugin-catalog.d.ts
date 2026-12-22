/**
 * v1.19：从 DSH 宿主已安装插件清单动态构建工具池插件目录。
 *
 * 数据来源（全部为宿主可选官方/运行时观测面，只读、缺失即降级，不内置任何插件或工具映射）：
 * 1. `pluginInventory.list()`：当前加载的插件条目与各 Agent Preset 组合行，含本地化标题/描述/图标；
 * 2. `pluginManager.listBundles()`：已安装第三方 bundle 的版本、描述、官网/安装标记与图标；
 * 3. `loader.entries()`：旧宿主未提供 pluginInventory 时的运行时 entry 兜底。
 *
 * 安全与资源约束：
 * - 所有文本去除控制字符并截断；图标仅接受受限白名单内的 base64 image data URL 且限制体积；
 * - 记录数、preset 名称数设上限；任何字段/服务异常 fail-soft，不抛出到网关主流程；
 * - 每个异步来源带超时，避免宿主服务挂起阻塞工具池采集。
 */
import type { LocalizedPluginText, PoolPluginOrigin, PoolPluginPhase } from '../contracts.js';
import { type HostLoaderLike } from './plugin-owners.js';
export interface HostPluginInventoryLike {
    list?: () => Promise<unknown>;
}
export interface HostPluginManagerLike {
    listBundles?: (options?: unknown) => Promise<unknown>;
}
export interface HostCatalogSources {
    pluginInventory?: HostPluginInventoryLike | null;
    pluginManager?: HostPluginManagerLike | null;
    loader?: HostLoaderLike | null;
}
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
export interface CollectHostPluginCatalogOptions {
    timeoutMs?: number;
    now?: number;
}
/** 解析宿主 LocalizedText 或普通字符串；仅保留 zh/en，未知对象取首个非空字符串。 */
export declare function readLocalizedPluginText(raw: unknown, max: number): LocalizedPluginText | undefined;
/** 限制图标为白名单 base64 data URL，拒绝 HTML/SVG 文本、脚本 URL 与超大负载。 */
export declare function sanitizePluginIcon(raw: unknown): string | undefined;
/** 解析宿主可选 catalog 服务；优先 ctx.get(..., false)，兼容直接属性与旧宿主。 */
export declare function resolveHostCatalogSources(host: {
    get?: (name: string, strict?: boolean) => unknown;
    pluginInventory?: unknown;
    pluginManager?: unknown;
    loader?: unknown;
}): HostCatalogSources;
/**
 * 采集宿主已安装/运行时插件目录。任何来源失败都保留其余来源，全部失败时返回空目录。
 */
export declare function collectHostPluginCatalog(sources: HostCatalogSources | null | undefined, options?: CollectHostPluginCatalogOptions): Promise<HostPluginCatalog>;
/** 二次防御：任何进入核心状态的目录快照都重新裁剪、白名单校验并去重（不信任上游对象）。 */
export declare function sanitizeHostPluginCatalog(raw: unknown): HostPluginCatalog;
/** 空目录（旧宿主或未采集前使用）。 */
export declare function emptyHostPluginCatalog(capturedAt?: number): HostPluginCatalog;
