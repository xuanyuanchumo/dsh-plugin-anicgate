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
/** 把 loader entry 的模块名归一成稳定的插件 ID；非包名（cordis:* / 路径）返回空串。 */
export declare function normalizePluginId(moduleName: unknown): string;
/**
 * 轻量剥离 JS 行/块注释（保留字符串与模板字面量），避免注释里提到的外部工具名被误判为归属证据。
 * 线性扫描、容错：不是完整解析器，异常输入只影响自身语料。
 */
export declare function stripComments(source: string): string;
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
 * 识别注册式命名标识符（通用命名约定启发式，不绑定具体插件/工具）：
 * - `register` 前缀允许直接匹配（`registerWaitAgent` / `registerListAgents`）；
 * - 其余泛动词必须带工具语义后缀（`applyReadTool` / `applyApplyPatchTool` / `createRunCodeTransport`），
 *   拒绝 `createSkill`、`makeReadImage`、`createReadStream`、`createWriteStream` 这类普通业务 helper。
 */
export declare function hasRegistrationStyleMatch(corpus: string, toolName: string): boolean;
/**
 * effect 标签里的工具名证据：要求工具名位于标签尾部（标识符段），并带注册语义或结构化的
 * `插件.工具名` 形态。这样 `tool-pwsh-persistent`、`skill-filesystem watcher`、
 * `ctx.on("fs/edit-intent")`、`clue agent read route` 这类描述性标签不会被误判为工具注册证据。
 */
export declare function hasToolLabelEvidence(label: string, toolName: string): boolean;
/**
 * 源码中是否存在工具定义字面量：
 * - 对象属性 `name: 'tool'` / `toolName: "tool"`；
 * - 工具名常量 `const TOOL_NAME = 'tool'` / `const CONNECTOR_TOOL = 'tool'`。
 * 要求引号闭合（避免 `name: "tool:identity"` 这类前缀误命中）。
 */
export declare function hasToolDefinitionLiteral(corpus: string, toolName: string): boolean;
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
