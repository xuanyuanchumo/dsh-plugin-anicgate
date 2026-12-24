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
import type { HostLoaderLike } from './plugin-owners.js';
import { type HostPluginCatalog } from './plugin-catalog-normalize.js';
export { emptyHostPluginCatalog, readLocalizedPluginText, sanitizeHostPluginCatalog, sanitizePluginIcon, type HostPluginCatalog, type HostPluginCatalogRecord, } from './plugin-catalog-normalize.js';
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
export interface CollectHostPluginCatalogOptions {
    timeoutMs?: number;
    now?: number;
}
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
