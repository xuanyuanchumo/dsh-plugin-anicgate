/** v1.36：宿主上下文类型、Agent 载荷提取与宿主事件桥接（从 index.ts 拆分）。 */
import { agentKeyOf, type GatewayCore, type AgentLike } from './gateway/core.js'
import type { ToolsScopeFace } from './host/adapter.js'

export interface GatewayHostContext {
  tools?: ToolsScopeFace
  on?: (event: string, listener: (...args: never[]) => unknown) => (() => void) | void
  get?: (name: string, strict?: boolean) => unknown
  inject?: (deps: string[], callback: (...args: never[]) => unknown) => unknown
  effect?: (fn: () => (() => void | Promise<void>) | void, label?: string) => unknown
  provide?: (name: string, value: unknown) => (() => void) | void
  webServer?: unknown
  workspaceRegistry?: unknown
  agentPresets?: unknown
  logger?: {
    debug?: (msg: string) => void
    info?: (msg: string) => void
    warn?: (msg: string) => void
    error?: (msg: string) => void
  }
  [key: string]: unknown
}

export function extractAgent(payload: unknown): AgentLike | null {
  if (typeof payload !== 'object' || payload === null) return null
  const p = payload as Record<string, unknown>
  const candidate = (p.agent ?? p) as AgentLike
  if (typeof candidate !== 'object' || candidate === null) return null
  if (candidate.ctx || candidate.session || candidate.sessionId || candidate.id) return candidate
  return null
}

export interface HostEventBridgeDeps {
  host: GatewayHostContext
  core: GatewayCore
  rememberAgent: (agent: AgentLike) => boolean
  scheduleCollect: (delay?: number) => void
  collectTools: () => Promise<void>
  debounceRef: { current: ReturnType<typeof setTimeout> | null }
  liveAgents: Map<string, AgentLike>
}

/** 注册宿主事件监听（tools/change、插件变更、预设/Agent 生命周期、session/event、pre-step 瀑布）。 */
export function registerHostEvents(deps: HostEventBridgeDeps, disposers: Array<() => void>): void {
  const { host, core, rememberAgent, scheduleCollect, collectTools, debounceRef, liveAgents } = deps
  if (typeof host.on !== 'function') return
  const on = host.on.bind(host)
  const onSafe = (event: string, listener: (...args: never[]) => unknown): void => {
    try {
      const d = on(event, listener)
      if (typeof d === 'function') disposers.push(d)
    } catch {
      // 某些宿主事件集合不同：逐个容错
    }
  }
  onSafe('tools/change', (() => {
    try {
      core.noteToolsChange()
      if (debounceRef.current) clearTimeout(debounceRef.current)
      const wait = Math.max(50, Number(core.config().debounceMs) || 200)
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null
        try {
          core.refreshPoolFromTools()
          core.onHostToolsChanged()
          core.metrics.inc('tools_change_rebuilt_total')
        } catch (err) {
          core.metrics.inc('pool_rebuild_failed_total')
          core.recordError('tools_change_rebuild', err)
        }
        void collectTools()
      }, wait)
      if (typeof (debounceRef.current as { unref?: () => void }).unref === 'function')
        (debounceRef.current as unknown as { unref: () => void }).unref()
    } catch (err) {
      core.metrics.inc('tools_change_error_total')
      core.recordError('tools_change_event', err)
    }
  }) as never)
  // v1.19：宿主插件安装/卸载/启停后刷新动态插件目录与工具归属。
  // 事件总线可能早于 pluginManager 服务就绪，始终注册监听（未知事件由 onSafe 容错）。
  onSafe('plugin-manager/changed', (() => {
    try {
      core.metrics.inc('plugin_catalog_change_total')
      scheduleCollect(0)
    } catch {
      // 插件事件监听器绝不外抛
    }
  }) as never)
  // v1.22：宿主在会话启动前确认/切换 Agent 预设 → 重建会话预设工作集并重新预置最小工具集
  onSafe('agent-preset/selected', ((sessionId: unknown, presetId: unknown) => {
    try {
      if (typeof sessionId === 'string' && typeof presetId === 'string')
        core.onAgentPresetSelected(sessionId, presetId)
    } catch (err) {
      core.metrics.inc('preset_selected_error_total')
      core.recordError('preset_selected', err)
    }
  }) as never)
  onSafe('agent/created', ((payload: unknown) => {
    const agent = extractAgent(payload)
    if (!agent) return
    try {
      const added = rememberAgent(agent)
      core.onAgentCreated(agent)
      if (added) scheduleCollect(0)
    } catch (err) {
      core.metrics.inc('agent_created_error_total')
      core.recordError('agent_created', err)
    }
  }) as never)
  onSafe('agent/disposed', ((payload: unknown) => {
    const agent = extractAgent(payload)
    if (!agent) return
    try {
      liveAgents.delete(agentKeyOf(agent))
      void core.onAgentDisposed(agent).catch((err) => {
        core.metrics.inc('dispose_error_total')
        core.recordError('agent_disposed', err)
      })
      scheduleCollect(0)
    } catch (err) {
      core.metrics.inc('dispose_error_total')
      core.recordError('agent_disposed', err)
    }
  }) as never)
  // v1.13：会话工作目录切换事件（GW-FR-023）；回调不抛错，避免宿主事件派发回滚
  onSafe('session/event', ((session: unknown, event: unknown) => {
    try {
      core.onSessionEvent(session, event)
    } catch (err) {
      core.metrics.inc('session_event_error_total')
      core.recordError('session_event', err)
    }
  }) as never)
  onSafe('agent/pre-step', (async (
    payload: unknown,
    next: () => Promise<{ kind?: string } | undefined>,
  ) => {
    const decision = await next()
    if (decision && decision.kind === 'reject') return decision
    const agent = extractAgent(payload)
    if (agent) {
      try {
        if (rememberAgent(agent)) scheduleCollect(0)
        await core.onPreStep(
          agent,
          (typeof payload === 'object' && payload !== null ? payload : {}) as Record<
            string,
            unknown
          >,
        )
      } catch (err) {
        core.metrics.inc('pre_step_error_total')
        core.recordError(
          'pre_step',
          err,
          core.config().failMode === 'closed' ? 'GW-E-501' : undefined,
        )
        if (core.config().failMode === 'closed') throw err
      }
    }
    return decision
  }) as never)
}
