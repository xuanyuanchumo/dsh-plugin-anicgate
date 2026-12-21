/**
 * v1.17：DSH 工具作用域采集与插件归属推断。
 *
 * 背景（DSH 0.3.0-rc.4 实证）：
 * - 根 `ctx.tools.getAll()` 只看到全局层工具（gateway_status/team_task_* 等）；
 * - 预设在独立 scope 中挂载内置工具插件，需经官方 `agentPresets.list()` +
 *   `agentPresets.acquireScope(id)` 取得 ScopeKey 后读取 `tools.getAll(scope.key)`；
 * - 每 Agent 提供者（web/office/team 等）通过 `AgentToolRegistry.set(agent, names)` 暴露，
 *   因此同时合并活跃 Agent 视角 `tools.getAll(agent)`；
 * - `ToolDefinition` 本身无 pluginId 字段，官方 `tool-catalog.md` 提供“工具名 → 插件包”映射，
 *   用于对内置工具做只读归属推断（显式 `def.pluginId` 永远优先）。
 *
 * 所有读取均只读；单个 scope 失败只计数不抛错，保留其他 scope 的结果。
 */
import type { HostToolDef } from '../pool/pool.js';
import type { ToolsScopeFace } from './adapter.js';
import { type HostOwnershipSources } from './plugin-owners.js';
export interface AgentPresetsFace {
    list?: () => Promise<readonly unknown[]>;
    acquireScope?: (id?: string) => Promise<{
        key: object;
    } & AsyncDisposable>;
}
export interface HostToolScopeSources {
    tools?: ToolsScopeFace;
    agentPresets?: AgentPresetsFace | null;
    /** 当前活跃 Agent 对象（可直接作为 tools.getAll(agent) 的 ScopeKey）。 */
    agents?: () => readonly unknown[];
    /** v1.18：可选宿主 loader/registry，用于推导第三方工具归属。 */
    ownership?: HostOwnershipSources | null;
}
export interface CollectedHostTools {
    defs: HostToolDef[];
    /** 成功读取的 scope 数（根 + 预设 + 活跃 Agent）。 */
    scopes: number;
    /** 读取失败的 scope 数（TOOL_REGISTRY_UNAVAILABLE 等，不使整次采集失败）。 */
    failedScopes: number;
    /** 尝试的预设数量。 */
    presetCount: number;
}
/**
 * DSH 0.3.0-rc.4 官方 tool-catalog.md 的“工具名 → 插件包”映射（使用去掉官方 npm scope 前缀后的包名）。
 * 同名工具（bash/pwsh 的非持久与持久实现）归到通用包；显式 def.pluginId 优先级更高。
 */
export declare const SHIPPED_TOOL_OWNERS: Readonly<Record<string, string>>;
/** 推断工具归属插件；显式 pluginId 优先，其次官方目录映射/前缀，未知返回 null。 */
export declare function inferToolPluginId(def: HostToolDef): string | null;
/** 纯转换：宿主 ToolDefinition[] → 池 HostToolDef[]（与 v1.8 起行为一致，新增归属推断）。 */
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
/** 从宿主配置抓取可见的 agentPresets 服务（缺失返回 null）。 */
export declare function resolveAgentPresets(host: {
    agentPresets?: unknown;
    get?: (name: string, strict?: boolean) => unknown;
}): AgentPresetsFace | null;
