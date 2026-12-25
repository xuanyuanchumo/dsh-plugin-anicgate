/** v1.36：内嵌工具（gateway_status / gateway_tools）注册与热切换（从 index.ts 拆分）。 */
import { agentKeyOf, type AgentLike, type GatewayCore } from './gateway/core.js'
import type { ToolsScopeFace } from './host/adapter.js'
import { renderJsonBounded } from './shared/tool-render.js'

export const INTERNAL_TOOL_NAMES = {
  status: 'gateway_status',
  discovery: 'gateway_tools',
} as const

export interface InternalToolsDeps {
  core: GatewayCore
  tools?: ToolsScopeFace
  scheduleCollect: (delay?: number) => void
}

export function createInternalToolsSync({ core, tools, scheduleCollect }: InternalToolsDeps): {
  syncInternalTools: () => boolean
  dispose: () => void
} {
  // 可选状态工具（默认关闭）与 progressive 发现入口工具（v1.20，默认开启）——支持热切换注册/注销
  let statusToolDisposer: (() => void) | null = null
  let discoveryToolDisposer: (() => void) | null = null
  const disposeTool = (d: (() => void) | null): null => {
    if (!d) return null
    try {
      d()
    } catch (err) {
      // 注销失败不阻塞
      core.recordError('dispose_tool', err)
    }
    return null
  }
  const syncInternalTools = (): boolean => {
    const cfg = core.config()
    let changed = false
    const canRegister = !!tools && typeof tools.register === 'function'
    const wantStatus = cfg.statusToolEnabled && canRegister
    if (!wantStatus && statusToolDisposer) {
      statusToolDisposer = disposeTool(statusToolDisposer)
      changed = true
    } else if (wantStatus && !statusToolDisposer) {
      try {
        const register = tools!.register!.bind(tools)
        const d = register({
          name: INTERNAL_TOOL_NAMES.status,
          description:
            'Inspect dsh-plugin-anicgate status for the current session (active tools, workspace, candidates).',
          parameters: { type: 'object', properties: {}, additionalProperties: false },
          // dsh-tools 0.3+：ToolDefinition 必须声明规范输出契约（schema 校验 + render 投影）
          output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args: unknown, value: unknown) => [
              { type: 'text', text: renderJsonBounded(value, 4000) },
            ],
          },
          execute: async (_args: unknown, exec?: unknown) => {
            // v1.8：从 ToolRunContext 读取当前会话 agent，返回该会话的网关状态（缺省时保持全局视图）
            const e = exec as { agent?: AgentLike; ctx?: { agent?: AgentLike } } | null | undefined
            const agent = e?.agent ?? e?.ctx?.agent
            return core.status(agent ? (agentKeyOf(agent) ?? undefined) : undefined)
          },
        })
        statusToolDisposer = typeof d === 'function' ? d : () => undefined
        changed = true
      } catch (err) {
        core.metrics.inc('status_tool_register_failed_total')
        core.recordError('register_status_tool', err)
      }
    }
    const wantDiscovery =
      cfg.unmanagedPolicy === 'progressive' && cfg.discoveryToolEnabled && canRegister
    if (!wantDiscovery && discoveryToolDisposer) {
      discoveryToolDisposer = disposeTool(discoveryToolDisposer)
      changed = true
    } else if (wantDiscovery && !discoveryToolDisposer) {
      try {
        const register = tools!.register!.bind(tools)
        const d = register({
          name: INTERNAL_TOOL_NAMES.discovery,
          description:
            'Discover, activate and deactivate host tools on demand. Hidden host tools are not advertised until activated. Use action=search with a natural-language query or keywords, then action=activate with tools=[names]; activation is not limited by tool count or token budget. Activated tools become visible on the next model step. Use action=deactivate to hide a tool for this session, action=list to browse names and action=status for visibility counts. Failures return structured {ok:false,error:{code,message}}; this tool never throws.',
          parameters: {
            type: 'object',
            properties: {
              action: {
                type: 'string',
                enum: ['search', 'activate', 'deactivate', 'list', 'status'],
                description: 'search | activate | deactivate | list | status',
              },
              query: {
                type: 'string',
                description: 'Natural-language need or keywords for action=search (max 240 chars).',
              },
              tools: {
                type: 'array',
                items: { type: 'string' },
                description:
                  'Tool names (non-empty array; repeats allowed) for action=activate or action=deactivate.',
              },
              limit: {
                type: 'integer',
                minimum: 1,
                description: 'Optional result limit for search (1-20) or list (1-50).',
              },
            },
            required: ['action'],
            additionalProperties: false,
          },
          output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args: unknown, value: unknown) => [
              { type: 'text', text: renderJsonBounded(value, 4000) },
            ],
          },
          execute: async (args: unknown, exec?: unknown) => {
            const e = exec as { agent?: AgentLike; ctx?: { agent?: AgentLike } } | null | undefined
            const agent = e?.agent ?? e?.ctx?.agent
            return core.handleGatewayTools(
              agent ? (agentKeyOf(agent) ?? undefined) : undefined,
              args ?? {},
            )
          },
        })
        discoveryToolDisposer = typeof d === 'function' ? d : () => undefined
        changed = true
      } catch (err) {
        core.metrics.inc('discovery_tool_register_failed_total')
        core.recordError('register_discovery_tool', err)
      }
    }
    const names: string[] = []
    if (statusToolDisposer) names.push(INTERNAL_TOOL_NAMES.status)
    if (discoveryToolDisposer) names.push(INTERNAL_TOOL_NAMES.discovery)
    core.setInternalTools(names)
    if (changed) {
      try {
        core.refreshPoolFromTools()
      } catch (err) {
        // 池刷新失败由 tools/change 或异步采集重试
        core.recordError('pool_refresh', err)
      }
      scheduleCollect(0)
    }
    return changed
  }
  return {
    syncInternalTools,
    dispose: () => {
      if (statusToolDisposer) statusToolDisposer = disposeTool(statusToolDisposer)
      if (discoveryToolDisposer) discoveryToolDisposer = disposeTool(discoveryToolDisposer)
    },
  }
}
