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
import type { HostToolDef } from '../pool/pool.js'
import type { ToolsScopeFace } from './adapter.js'
import { resolveHostToolOwners, type HostOwnershipSources } from './plugin-owners.js'

export interface AgentPresetsFace {
  list?: () => Promise<readonly unknown[]>
  acquireScope?: (id?: string) => Promise<{ key: object } & AsyncDisposable>
}

export interface HostToolScopeSources {
  tools?: ToolsScopeFace
  agentPresets?: AgentPresetsFace | null
  /** 当前活跃 Agent 对象（可直接作为 tools.getAll(agent) 的 ScopeKey）。 */
  agents?: () => readonly unknown[]
  /** v1.18：可选宿主 loader/registry，用于推导第三方工具归属。 */
  ownership?: HostOwnershipSources | null
}

export interface CollectedHostTools {
  defs: HostToolDef[]
  /** 成功读取的 scope 数（根 + 预设 + 活跃 Agent）。 */
  scopes: number
  /** 读取失败的 scope 数（TOOL_REGISTRY_UNAVAILABLE 等，不使整次采集失败）。 */
  failedScopes: number
  /** 尝试的预设数量。 */
  presetCount: number
}

/**
 * DSH 0.3.0-rc.4 官方 tool-catalog.md 的“工具名 → 插件包”映射（使用去掉官方 npm scope 前缀后的包名）。
 * 同名工具（bash/pwsh 的非持久与持久实现）归到通用包；显式 def.pluginId 优先级更高。
 */
export const SHIPPED_TOOL_OWNERS: Readonly<Record<string, string>> = Object.freeze({
  gateway_status: 'dsh-plugin-anicgate',
  im_history: 'dsh-im',
  im_members: 'dsh-im',
  im_read: 'dsh-im',
  im_read_file: 'dsh-im',
  im_read_image: 'dsh-im',
  im_reply: 'dsh-im',
  im_send: 'dsh-im',
  im_send_file: 'dsh-im',
  session_send_message: 'dsh-tool-session-control',
  plugin_manager: 'dsh-plugin-manager',
  plugin_market: 'dsh-plugin-market',
  list_mcp_resource_templates: 'dsh-mcp-resources',
  list_mcp_resources: 'dsh-mcp-resources',
  read_mcp_resource: 'dsh-mcp-resources',
  stagehand_act: 'dsh-experimental-browser-use-stagehand-native',
  stagehand_extract: 'dsh-experimental-browser-use-stagehand-native',
  stagehand_navigate: 'dsh-experimental-browser-use-stagehand-native',
  stagehand_observe: 'dsh-experimental-browser-use-stagehand-native',
  stagehand_screenshot: 'dsh-experimental-browser-use-stagehand-native',
  stagehand_tabs: 'dsh-experimental-browser-use-stagehand-native',
  ask_user_question: 'dsh-tool-ask-user',
  run_code: 'dsh-tool-registry-ptc',
  // v1.18：DSH 0.3.0-rc.4 官方 @deepseek-ai/dsh-cua 注册的计算机操作工具（官方目录文本未列出，源码实证）。
  cua_run_code: 'dsh-cua',
  exit_plan_mode: 'dsh-plan-mode',
  bash: 'dsh-tool-bash',
  document_convert: 'dsh-tool-document',
  document_recalculate: 'dsh-tool-document',
  document_render: 'dsh-tool-document',
  present: 'dsh-tool-present',
  pwsh: 'dsh-tool-pwsh',
  cordis_inspect: 'dsh-tool-cordis',
  str_replace_editor: 'dsh-tool-str-replace-editor',
  apply_patch: 'dsh-tool-fs',
  edit: 'dsh-tool-fs',
  read: 'dsh-tool-fs',
  read_image: 'dsh-tool-fs',
  write: 'dsh-tool-fs',
  glob: 'dsh-tool-fs-search',
  grep: 'dsh-tool-fs-search',
  change_host: 'dsh-tool-exec-host',
  list_host: 'dsh-tool-exec-host',
  terminal_close: 'dsh-tool-terminal',
  terminal_list: 'dsh-tool-terminal',
  terminal_open: 'dsh-tool-terminal',
  terminal_read: 'dsh-tool-terminal',
  terminal_send: 'dsh-tool-terminal',
  terminal_signal: 'dsh-tool-terminal',
  user_terminal_list: 'dsh-terminal-panel',
  user_terminal_read: 'dsh-terminal-panel',
  create_goal: 'dsh-tool-goal',
  get_goal: 'dsh-tool-goal',
  update_goal: 'dsh-tool-goal',
  schedule_create: 'dsh-tool-schedule',
  schedule_edit: 'dsh-tool-schedule',
  schedule_list: 'dsh-tool-schedule',
  schedule_view: 'dsh-tool-schedule',
  lsp: 'dsh-tool-lsp',
  ralph: 'dsh-tool-ralph',
  'ralph-loop': 'dsh-tool-ralph',
  skill: 'dsh-tool-skill',
  list_session: 'dsh-tool-session-list',
  list_workspace: 'dsh-tool-session-list',
  session_event_read: 'dsh-tool-session-query',
  session_event_search: 'dsh-tool-session-query',
  session_event_trace: 'dsh-tool-session-query',
  session_search: 'dsh-tool-session-query',
  session_trace: 'dsh-tool-session-query',
  subagent_oar: 'dsh-experimental-tool-subagent-oar',
  list_subagent_models: 'dsh-tool-subagent',
  subagent: 'dsh-tool-subagent',
  subagent_fork: 'dsh-tool-subagent',
  interrupt_agent: 'dsh-tool-subagent-control',
  list_agents: 'dsh-tool-subagent-control',
  send_message: 'dsh-tool-subagent-control',
  wait_agent: 'dsh-tool-subagent-control',
  job_kill: 'dsh-tool-jobs',
  job_list: 'dsh-tool-jobs',
  job_output: 'dsh-tool-jobs',
  team_task_create: 'dsh-tool-agent-team',
  team_task_get: 'dsh-tool-agent-team',
  team_task_list: 'dsh-tool-agent-team',
  team_task_update: 'dsh-tool-agent-team',
  todo_write: 'dsh-tool-todo',
  enter_worktree: 'dsh-experimental-tool-worktree',
  exit_worktree: 'dsh-experimental-tool-worktree',
  workflow: 'dsh-tool-workflow',
  load_workspace_dependencies: 'dsh-tool-workspace-dependencies',
  web_fetch: 'dsh-tool-web',
  web_search: 'dsh-tool-web',
})

/** 动态/带后缀工具名的前缀归属（如 future 版本新增 team_task_*）。 */
const PREFIX_OWNERS: ReadonlyArray<readonly [string, string]> = [
  ['team_task_', 'dsh-tool-agent-team'],
  ['stagehand_', 'dsh-experimental-browser-use-stagehand-native'],
  ['terminal_', 'dsh-tool-terminal'],
  ['user_terminal_', 'dsh-terminal-panel'],
  ['schedule_', 'dsh-tool-schedule'],
  ['document_', 'dsh-tool-document'],
  ['session_event_', 'dsh-tool-session-query'],
  ['im_', 'dsh-im'],
]

/** 推断工具归属插件；显式 pluginId 优先，其次官方目录映射/前缀，未知返回 null。 */
export function inferToolPluginId(def: HostToolDef): string | null {
  if (typeof def.pluginId === 'string') {
    const explicit = def.pluginId.trim()
    if (explicit.length > 0) return explicit.slice(0, 128)
  }
  const name = typeof def.name === 'string' ? def.name : ''
  if (!name) return null
  const mapped = Object.prototype.hasOwnProperty.call(SHIPPED_TOOL_OWNERS, name)
    ? SHIPPED_TOOL_OWNERS[name]
    : undefined
  if (mapped) return mapped
  for (const [prefix, owner] of PREFIX_OWNERS) {
    if (name.startsWith(prefix)) return owner
  }
  return null
}

/** 纯转换：宿主 ToolDefinition[] → 池 HostToolDef[]（与 v1.8 起行为一致，新增归属推断）。 */
export function parseHostToolDefs(list: readonly unknown[]): HostToolDef[] {
  const allNames: string[] = []
  for (const item of list) {
    if (typeof item === 'object' && item !== null) {
      const n = (item as { name?: unknown }).name
      if (typeof n === 'string') allNames.push(n)
    }
  }
  const defs: HostToolDef[] = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const t = item as Record<string, unknown>
    if (typeof t.name !== 'string') continue
    const def: HostToolDef = { name: t.name, parameters: t.parameters ?? {} }
    if (typeof t.description === 'string') def.description = t.description
    if (Array.isArray(t.tags)) def.tags = t.tags.filter((x): x is string => typeof x === 'string')
    if (typeof t.pluginId === 'string' && t.pluginId.trim().length > 0) {
      def.pluginId = t.pluginId.trim().slice(0, 128)
      def.explicitPluginId = def.pluginId
    }
    // v1.8：观测宿主 dsh-tools 0.3+ 的 guidance / deferLoading（只读容错，旧宿主缺字段不报错）
    if (t.deferLoading === true) def.deferLoading = true
    if (t.guidance !== undefined && t.guidance !== null) {
      const g = t.guidance as
        | { text?: unknown }
        | string
        | ((available: readonly string[]) => unknown)
      const textSrc: unknown =
        typeof g === 'string' || typeof g === 'function'
          ? g
          : g !== null && typeof g === 'object'
            ? g.text
            : undefined
      if (typeof textSrc === 'string') {
        def.guidance = textSrc.slice(0, 8000)
      } else if (typeof textSrc === 'function') {
        try {
          const out = (textSrc as (available: readonly string[]) => unknown)(allNames)
          if (typeof out === 'string') def.guidance = out.slice(0, 8000)
          else def.guidanceUnreadable = true
        } catch {
          def.guidanceUnreadable = true
        }
      } else {
        def.guidanceUnreadable = true
      }
    }
    def.pluginId = inferToolPluginId(def)
    defs.push(def)
  }
  return defs
}

/** 读取单个作用域（undefined=根；ScopeKey/Agent=对应作用域）的工具。 */
export function readHostToolScope(
  tools: ToolsScopeFace | undefined,
  scope?: unknown,
): HostToolDef[] {
  if (!tools || typeof tools.getAll !== 'function') return []
  const list = tools.getAll(scope)
  if (!Array.isArray(list)) return []
  return parseHostToolDefs(list)
}

/** 同步读取根作用域（向后兼容测试/旧宿主）；吞掉 TOOL_REGISTRY_UNAVAILABLE 返回空。 */
export function readHostToolDefs(
  tools: ToolsScopeFace | undefined,
  scope?: unknown,
): HostToolDef[] {
  try {
    return readHostToolScope(tools, scope)
  } catch {
    return []
  }
}

/**
 * 合并采集：根作用域 ∪ 每个可用预设作用域 ∪ 活跃 Agent 作用域。
 * 同名工具保留首次出现（显式/根优先），避免跨预设重复计数。
 */
export async function collectHostToolDefs(
  sources: HostToolScopeSources,
): Promise<CollectedHostTools> {
  const tools = sources.tools
  const byName = new Map<string, HostToolDef>()
  let scopes = 0
  let failedScopes = 0
  let presetCount = 0
  const add = (defs: readonly HostToolDef[]): void => {
    for (const def of defs) {
      if (!byName.has(def.name)) byName.set(def.name, def)
    }
  }

  if (tools && typeof tools.getAll === 'function') {
    try {
      add(readHostToolScope(tools, undefined))
      scopes += 1
    } catch {
      failedScopes += 1
    }
  }

  const presets = sources.agentPresets
  if (
    presets &&
    typeof presets.list === 'function' &&
    typeof presets.acquireScope === 'function' &&
    tools &&
    typeof tools.getAll === 'function'
  ) {
    let rows: readonly unknown[] = []
    try {
      rows = await presets.list()
    } catch {
      failedScopes += 1
    }
    if (Array.isArray(rows)) {
      for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue
        const row = raw as { id?: unknown; broken?: unknown }
        if (typeof row.id !== 'string' || row.id.length === 0 || typeof row.broken === 'string')
          continue
        presetCount += 1
        let lease: ({ key: object } & AsyncDisposable) | null = null
        try {
          lease = await presets.acquireScope(row.id)
          const key = lease?.key
          if (key && typeof key === 'object') {
            add(readHostToolScope(tools, key))
            scopes += 1
          } else {
            failedScopes += 1
          }
        } catch {
          failedScopes += 1
        } finally {
          try {
            if (lease && typeof lease[Symbol.asyncDispose] === 'function') {
              await lease[Symbol.asyncDispose]()
            }
          } catch {
            // 释放失败不影响已采集数据
          }
        }
      }
    }
  }

  if (tools && typeof tools.getAll === 'function' && typeof sources.agents === 'function') {
    let agents: readonly unknown[] = []
    try {
      agents = sources.agents()
    } catch {
      agents = []
    }
    for (const agent of agents) {
      if (!agent || typeof agent !== 'object') continue
      try {
        add(readHostToolScope(tools, agent))
        scopes += 1
      } catch {
        failedScopes += 1
      }
    }
  }

  const defs = [...byName.values()]
  if (sources.ownership && defs.length > 0) {
    try {
      // v1.18：仅对显式 pluginId 与官方目录之外的未知工具做运行时归属推导，不覆盖官方映射。
      const unknown = defs.filter(
        (d) =>
          !(typeof d.explicitPluginId === 'string' && d.explicitPluginId.trim().length > 0) &&
          !Object.prototype.hasOwnProperty.call(SHIPPED_TOOL_OWNERS, d.name),
      )
      if (unknown.length > 0) {
        const owners = resolveHostToolOwners(
          unknown.map((d) => ({
            name: d.name,
            description: d.description,
            explicitPluginId: d.explicitPluginId ?? null,
            nameInCatalog: false,
          })),
          sources.ownership,
        )
        for (const def of defs) {
          const owner = owners.get(def.name)
          if (owner) def.pluginId = owner.slice(0, 128)
        }
      }
    } catch {
      // 动态归属失败保留静态推断结果
    }
  }
  return { defs, scopes, failedScopes, presetCount }
}

/** 从宿主配置抓取可见的 agentPresets 服务（缺失返回 null）。 */
export function resolveAgentPresets(host: {
  agentPresets?: unknown
  get?: (name: string, strict?: boolean) => unknown
}): AgentPresetsFace | null {
  const usable = (svc: unknown): AgentPresetsFace | null => {
    if (!svc || typeof svc !== 'object') return null
    const face = svc as AgentPresetsFace
    return typeof face.list === 'function' && typeof face.acquireScope === 'function' ? face : null
  }
  // 先走 ctx.get；可选服务直接属性访问在部分 Cordis 版本上可能抛错，单独隔离。
  try {
    if (typeof host.get === 'function') {
      const viaGet = usable(host.get('agentPresets', false))
      if (viaGet) return viaGet
    }
  } catch {
    // 继续尝试直接属性
  }
  try {
    return usable(host.agentPresets)
  } catch {
    return null
  }
}
