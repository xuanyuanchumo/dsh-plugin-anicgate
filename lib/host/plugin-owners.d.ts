/**
 * v1.18：从 DSH 宿主运行时只读推导第三方/新内置工具 → 插件包归属。
 *
 * 背景（DSH 0.3.0-rc.4 实证）：
 * - `ToolDefinition` 没有 pluginId；官方 `tool-catalog.md` 只覆盖内置工具。
 * - Cordis Loader 的每个 entry 持有 `moduleNamespace` 与根 fiber；插件通过 `ctx.inject()` /
 *   `ctx.plugin()` 创建的派生 fiber 会被 registry 记录并继承 `fiber.entry`。
 * - 遍历 `ctx.registry.values()` 中所有带 entry 的 fiber，可收集该插件的回调源码、
 *   exported 函数源码与 Cordis effect 诊断标签（`fiber.getEffects()`）；它们均为只读数据。
 * - 归属优先级：宿主显式 `def.pluginId` → 官方静态目录 → 运行时动态推导 → 命名前缀兜底。
 *
 * 动态推导按精确度依次进行（全部失败则返回未归属，绝不猜测到多个候选之一）：
 * 1. effect 标签含精确工具名（如 `dsh-plugin-dev-kb: register dsh_kb_search`）；
 * 2. 插件回调/导出函数源码含精确工具名标识符（含子 fiber 与 moduleNamespace 导出）；
 * 3. 源码含描述文本的独特片段；
 * 4. 包名 token 与工具名前缀/token 唯一高分匹配（如 vault_* → dsh-token-vault）；
 * 5. 仅剩唯一候选且其剩余注册槽位恰好等于剩余未归属工具数。
 *
 * 所有输入都来自可选宿主服务；任何字段缺失、访问抛错、超大源码都安全降级。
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
}
export interface ToolOwnershipInput {
    name: string;
    description?: string;
    explicitPluginId?: string | null;
    nameInCatalog?: boolean;
}
/** 把 loader entry 的模块名归一成稳定的插件 ID；非包名（cordis:* / 路径）返回空串。 */
export declare function normalizePluginId(moduleName: unknown): string;
/**
 * 从 loader entries 与 registry fibers 构建候选插件列表（纯同步只读，全部容错）。
 * 根 entry fiber 与同 entry 的派生 fiber 合并到同一候选；同包多条 entry 也合并。
 */
export declare function buildPluginOwnerCandidates(entriesInput: Iterable<HostLoaderEntryLike> | null | undefined, registryValues?: Iterable<{
    fibers?: Iterable<HostFiberLike>;
}> | null): PluginOwnerCandidate[];
/** 读取宿主可选 loader/registry 服务；优先 `ctx.get(..., false)`，避免可选属性直接访问抛错。 */
export declare function resolveHostOwnershipSources(host: {
    get?: (name: string, strict?: boolean) => unknown;
    loader?: unknown;
    registry?: unknown;
}): HostOwnershipSources;
/** 在文本中查找精确标识符边界匹配（避免 `read` 命中 `thread`）。 */
export declare function containsIdentifier(text: string, needle: string): boolean;
/**
 * 纯函数：为未归属工具推导插件 ID（返回 name → pluginId）。
 * 只处理没有显式 pluginId、也不在官方静态目录中的工具。多候选无法唯一判定时留空。
 */
export declare function attributeToolOwners(tools: readonly ToolOwnershipInput[], candidatesInput: readonly PluginOwnerCandidate[]): Map<string, string>;
/** 从宿主收集动态归属表；服务缺失/异常返回空 Map。 */
export declare function resolveHostToolOwners(tools: readonly ToolOwnershipInput[], sources: HostOwnershipSources | null | undefined): Map<string, string>;
