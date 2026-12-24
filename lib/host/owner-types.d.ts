/**
 * v1.33：宿主插件归属域类型契约（从 host/plugin-owners.ts 拆分）。
 * 仅声明只读宿主运行时形状与归属候选结构，无运行时依赖。
 */
export interface HostEffectLike {
    label?: unknown;
    children?: readonly HostEffectLike[];
}
export interface HostFiberLike {
    uid?: number | null;
    runtime?: {
        callback?: unknown;
    } | null;
    entry?: HostLoaderEntryLike | null;
    getEffects?: () => readonly HostEffectLike[];
}
export interface HostLoaderEntryLike {
    options?: {
        id?: unknown;
        name?: unknown;
    } | null;
    fiber?: HostFiberLike | null;
    moduleNamespace?: unknown;
}
export interface HostLoaderLike {
    entries?: () => Iterable<HostLoaderEntryLike>;
}
export interface HostRegistryLike {
    values?: () => Iterable<{
        fibers?: Iterable<HostFiberLike>;
    }>;
}
export interface HostOwnershipSources {
    loader?: HostLoaderLike | null;
    registry?: HostRegistryLike | null;
}
export interface PluginOwnerCandidate {
    /** 归一化插件 ID：官方包去 `@deepseek-ai/` 前缀；第三方保留 scope。 */
    pluginId: string;
    entryId: string;
    /** 该插件收集到的 `tools.register()` effect 数（可能跨子 fiber）。 */
    registerCount: number;
    /** Cordis effect 诊断标签（截断、限量）。 */
    labels: readonly string[];
    /** 合并后的函数源码语料（截断）。 */
    corpus: string;
    /** v1.19：仅来自宿主插件清单（无运行时 fiber 证据），只参与包名 token 匹配。 */
    catalogOnly?: boolean;
}
/** v1.19：宿主插件目录提供的归属提示（只读结构化字段，不依赖 plugin-catalog 类型）。 */
export interface CatalogOwnerHint {
    pluginId: string;
    enabled?: boolean;
    phase?: string | null;
}
export interface ToolOwnershipInput {
    name: string;
    description?: string;
    explicitPluginId?: string | null;
    nameInCatalog?: boolean;
}
