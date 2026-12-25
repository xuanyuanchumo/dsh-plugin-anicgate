/**
 * v1.17：DSH 工具作用域采集与插件归属推断。
 * v1.19：移除内置静态工具归属表，改由宿主插件目录 + 运行时只读证据动态归属。
 *
 * 背景（DSH 0.3.0-rc.4 实证）：
 * - 根 `ctx.tools.getAll()` 只看到全局层工具（gateway_status 等）；
 * - 预设在独立 scope 中挂载内置工具插件，需经官方 `agentPresets.list()` +
 *   `agentPresets.acquireScope(id)` 取得 ScopeKey 后读取 `tools.getAll(scope.key)`；
 * - 每 Agent 提供者（web/office/team 等）通过 `AgentToolRegistry.set(agent, names)` 暴露，
 *   因此同时合并活跃 Agent 视角 `tools.getAll(agent)`；
 * - `ToolDefinition` 本身无 pluginId 字段；v1.19 不再内置“工具名 → 插件包”表，
 *   仅对宿主显式 `def.pluginId`、运行时证据与宿主插件清单包名做动态推导，
 *   无法可靠判定时保持 `pluginId = null`（工具池展示为“未归属”）。
 *
 * 所有读取均只读；单个 scope 失败只计数不抛错，保留其他 scope 的结果。
 */
import type { HostToolDef } from '../pool/pool.js';
import type { ToolsScopeFace } from './adapter.js';
import { type CatalogOwnerHint, type HostOwnershipSources } from './plugin-owners.js';
export interface AgentPresetsFace {
    list?: () => Promise<readonly unknown[]>;
    acquireScope?: (id?: string) => Promise<{
        key: unknown;
    } & AsyncDisposable>;
    /** v1.22：实时 Agent 绑定的预设 id（dsh-agent-preset-registry#composedPreset）。 */
    composedPreset?: (ctx?: unknown) => string | undefined | null;
    /** v1.22：会话日志记录的预设 id（dsh-agent-preset-registry#presetForSession）。 */
    presetForSession?: (session?: unknown) => string | null | undefined;
}
export interface HostToolScopeSources {
    tools?: ToolsScopeFace;
    agentPresets?: AgentPresetsFace | null;
    /** 当前活跃 Agent 对象（可直接作为 tools.getAll(agent) 的 ScopeKey）。 */
    agents?: () => readonly unknown[];
    /** v1.18：可选宿主 loader/registry，用于推导工具归属。 */
    ownership?: HostOwnershipSources | null;
    /** v1.19：宿主插件目录提示（含仅存在于 preset/清单中的插件包名）。 */
    catalog?: readonly CatalogOwnerHint[] | null;
    /** v1.36：本插件自注册工具名 → 自身插件 ID（不依赖 exported apply 源码字面量证据）。 */
    internalOwners?: Readonly<Record<string, string>> | null;
}
export interface CollectedHostTools {
    defs: HostToolDef[];
    /** 成功读取的 scope 数（根 + 预设 + 活跃 Agent）。 */
    scopes: number;
    /** 读取失败的 scope 数（TOOL_REGISTRY_UNAVAILABLE 等，不使整次采集失败）。 */
    failedScopes: number;
    /** 尝试的预设数量。 */
    presetCount: number;
    /** v1.22：每个预设作用域直接可见的工具名（id → names；用于会话预设感知与状态投影）。 */
    presetTools: Record<string, string[]>;
    /** v1.22：根作用域（全局插件）工具名；对所有 Agent 作用域可见，纳入会话预设工作集。 */
    rootTools: string[];
}
/** 推断工具显式归属插件；显式 pluginId 优先，未显式声明时返回 null（等待动态归属）。 */
export declare function inferToolPluginId(def: HostToolDef): string | null;
/** 纯转换：宿主 ToolDefinition[] → 池 HostToolDef[]（v1.19 不再做静态目录推断）。 */
export declare function parseHostToolDefs(list: readonly unknown[]): HostToolDef[];
/** 读取单个作用域（undefined=根；ScopeKey/Agent=对应作用域）的工具。 */
export declare function readHostToolScope(tools: ToolsScopeFace | undefined, scope?: unknown): HostToolDef[];
/** 同步读取根作用域（向后兼容测试/旧宿主）；吞掉 TOOL_REGISTRY_UNAVAILABLE 返回空。 */
export declare function readHostToolDefs(tools: ToolsScopeFace | undefined, scope?: unknown): HostToolDef[];
/**
 * 合并采集：根作用域 ∪ 每个可用预设作用域 ∪ 活跃 Agent 作用域。
 * 同名工具保留首次出现（显式/根优先），避免跨预设重复计数。
 */
export declare function collectHostToolDefs(sources: HostToolScopeSources): Promise<CollectedHostTools>;
/**
 * v1.22：解析活跃 Agent 的预设 id（只读、容错）。
 * 优先级：实时组合 `composedPreset(agent.ctx)` → 会话记录 `presetForSession(agent.session)`
 * → 常见对象字段（兼容旧宿主 / 测试替身）。
 */
export declare function resolveAgentPresetId(presets: AgentPresetsFace | null | undefined, agent: unknown): string | null;
/** 从宿主配置抓取可见的 agentPresets 服务（缺失返回 null）。 */
export declare function resolveAgentPresets(host: {
    agentPresets?: unknown;
    get?: (name: string, strict?: boolean) => unknown;
}): AgentPresetsFace | null;
