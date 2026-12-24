/**
 * v1.18：从 DSH 宿主运行时只读推导第三方/新内置工具 → 插件包归属。
 * v1.19：移除内置静态工具归属表，改为「宿主显式 pluginId + 宿主插件清单 + 运行时证据」。
 *
 * 背景（DSH 0.3.0-rc.4 实证）：
 * - `ToolDefinition` 没有 pluginId；官方 `tool-catalog.md` 只覆盖内置工具。
 * - Cordis Loader 的每个 entry 持有 `moduleNamespace` 与根 fiber；插件通过 `ctx.inject()` /
 *   `ctx.plugin()` 创建的派生 fiber 会被 registry 记录并继承 `fiber.entry`。
 * - 遍历 `ctx.registry.values()` 中所有带 entry 的 fiber，可收集该插件的回调源码、
 *   exported 函数源码与 Cordis effect 诊断标签（`fiber.getEffects()`）；它们均为只读数据。
 * - 归属优先级：宿主显式 `def.pluginId` → 运行时动态推导（标签/源码/注册式命名/描述片段）
 *   → 宿主已安装插件包名 token 唯一匹配；多候选冲突时返回未归属，绝不猜测。
 *
 * 动态推导按精确度依次进行（全部失败则返回未归属，绝不猜测到多个候选之一）：
 * 1. effect 标签尾部精确工具名（如 `tool-agent-team.team_task_create`）；
 * 2. 源码中的工具定义字面量（`name: 'tool'` / `toolName: 'tool'`，覆盖简单工具名）；
 * 2b. 源码中的注册式命名标识符（`applyReadTool` / `registerWaitAgent` / `createRunCodeTransport`）；
 * 2c. 多词工具名的源码精确标识符（仅取真正注册过工具的运行时插件，避免服务包描述噪声）；
 * 3. 源码含描述文本的独特片段；
 * 4. 包名 token 与工具名前缀/token 高分匹配（含宿主插件清单中的 catalogOnly 候选；
 *    同分时优先实际注册过工具的运行时候选，如 dsh-tool-schedule 胜过 dsh-schedule 服务包）；
 * 5. 仅剩唯一候选且其剩余注册槽位恰好等于剩余未归属工具数。
 *
 * 所有输入都来自可选宿主服务；任何字段缺失、访问抛错、超大源码都安全降级。
 */
export { containsIdentifier, hasRegistrationStyleMatch, hasToolDefinitionLiteral, hasToolLabelEvidence, } from './owner-evidence.js';
import type { CatalogOwnerHint, HostFiberLike, HostLoaderEntryLike, HostOwnershipSources, PluginOwnerCandidate, ToolOwnershipInput } from './owner-types.js';
export type { CatalogOwnerHint, HostEffectLike, HostFiberLike, HostLoaderEntryLike, HostLoaderLike, HostOwnershipSources, HostRegistryLike, PluginOwnerCandidate, ToolOwnershipInput, } from './owner-types.js';
export { normalizePluginId, stripComments } from './owner-collect.js';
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
/**
 * v1.19：把宿主插件清单（无运行时 fiber 证据的包）合并进候选；已有运行时候选优先。
 * 仅纳入当前启用或 active 的插件，避免禁用/失败插件抢占前缀匹配。
 */
export declare function mergeCatalogOwnerCandidates(runtimeCandidates: readonly PluginOwnerCandidate[], hints: readonly CatalogOwnerHint[] | null | undefined): PluginOwnerCandidate[];
/**
 * 纯函数：为未归属工具推导插件 ID（返回 name → pluginId）。
 * 只处理没有显式 pluginId 的工具；多候选无法唯一判定时留空。
 */
export declare function attributeToolOwners(tools: readonly ToolOwnershipInput[], candidatesInput: readonly PluginOwnerCandidate[]): Map<string, string>;
/** 从宿主收集动态归属表；服务缺失/异常返回空 Map。catalogHints 为 v1.19 宿主插件目录提示。 */
export declare function resolveHostToolOwners(tools: readonly ToolOwnershipInput[], sources: HostOwnershipSources | null | undefined, catalogHints?: readonly CatalogOwnerHint[] | null): Map<string, string>;
