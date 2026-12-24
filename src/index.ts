import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { agentKeyOf, GatewayCore, type AgentLike, type GatewayCoreOptions } from './gateway/core.js'
import { DEFAULT_CONFIG, normalizeConfig, type Config as GatewayConfig } from './config.js'
import { detectCapabilities, type ToolsScopeFace } from './host/adapter.js'
import {
  collectHostToolDefs,
  readHostToolDefs,
  resolveAgentPresetId,
  resolveAgentPresets,
} from './host/tool-scopes.js'
import { resolveHostOwnershipSources } from './host/plugin-owners.js'
import {
  collectHostPluginCatalog,
  emptyHostPluginCatalog,
  resolveHostCatalogSources,
  type HostPluginCatalog,
} from './host/plugin-catalog.js'
import { createHostWorkspaceSource } from './host/workspace-source.js'
import { mountBridge } from './bridge/mount.js'
import { createHostConfigPersistence } from './host/config-editor.js'
import type { GatewayServiceFace } from './bridge/service.js'
import type { HostToolDef } from './pool/pool.js'
import { renderJsonBounded } from './shared/tool-render.js'
import { resolveStoreDir } from './workspace/store.js'

/** Cordis 插件名：与包名、dsh-plugin.json#id、cordis.patch.yml#id 一致（DSH 单包插件规范）。 */
export const name = 'dsh-plugin-anicgate'

/** 宿主 tools 是硬依赖；webServer / workingDirectory 由能力探测决定，缺失时逐面降级。 */
export const inject = ['tools'] as const

/**
 * 单包插件根配置（与 Schemastery schema 同名；嵌套对象由 normalizeConfig 严格校验）。
 * 官方插件入口四件套之一：类型与 schema 值同时导出。
 */
export interface Config extends GatewayConfig {}

/** 插件配置 Schema（网关核心字段 + 内嵌 `bridge` 面板桥子树；深层对象由 normalizeConfig 严格校验）。 */
export const Config: Schema<Config> = Schema.object({
  enabled: Schema.boolean().default(true).description('是否启用工具网关'),
  mode: Schema.string()
    .default('scope-restrict')
    .description('scope-restrict | dispatch-proxy | observe-only'),
  failMode: Schema.string().default('open').description('异常降级：open 透传 / closed 拒绝'),
  unmanagedPolicy: Schema.string()
    .default('progressive')
    .description('未纳管工具策略 progressive | pass-through | deny'),
  admissionPolicy: Schema.string()
    .default('open')
    .description('准入策略 open（默认，激活不受工具数/token 限制）| legacy-cap（旧硬上限兼容）'),
  discoveryToolEnabled: Schema.boolean()
    .default(true)
    .description('progressive 模式下注册 gateway_tools 按需发现/激活入口'),
  autoBaseEnabled: Schema.boolean()
    .default(true)
    .description('progressive 模式下官方核心最小初始注入（open）；legacy-cap 保留旧只读自动常驻'),
  presetAwareEnabled: Schema.boolean()
    .default(true)
    .description('继承会话 Agent Preset 真实工具作用域配置最小工具集与发现范围'),
  presetToolsetBaseEnabled: Schema.boolean()
    .default(true)
    .description(
      'open 准入下把会话 Agent Preset 包含的官方工具集作为最小常驻集（其余工具保持动态方案）',
    ),
  dynamicBaseEnabled: Schema.boolean()
    .default(true)
    .description('legacy-cap 模式下会话调用频率晋升基础常驻集（open 无容量压力时不生效）'),
  promoteAfterCalls: Schema.number().default(3),
  dynamicBudgetEnabled: Schema.boolean()
    .default(true)
    .description('legacy-cap 模式下按基础集体量动态计算预算（open 仅作观测参考）'),
  dynamicBudgetReserveRatio: Schema.number().default(0.5),
  maxPoolTools: Schema.number()
    .default(0)
    .description('工具池软容量：0=不设上限（默认）；正数仅作软下限并自动扩容，永不截断'),
  baseTools: Schema.array(Schema.string()).default([]),
  maxBaseTools: Schema.number().default(24),
  allowEmptyBase: Schema.boolean().default(true),
  maxActiveTools: Schema.number().default(60),
  maxActiveTokens: Schema.number().default(12000),
  maxUnlockPerStep: Schema.number().default(3),
  tokenWarnRatio: Schema.number().default(0.8),
  filterEnabled: Schema.boolean().default(true),
  filterMode: Schema.string().default('rules+keywords'),
  autoUnlock: Schema.boolean().default(true),
  autoUnlockThreshold: Schema.number().default(0.75),
  unlockCooldownSteps: Schema.number().default(2),
  synonyms: Schema.any().description('标签同义词表'),
  toolKeywords: Schema.any().description('按工具名追加关键词'),
  guardEnabled: Schema.boolean().default(true),
  fallbackGuard: Schema.string().default('pre-execute'),
  ptcPolicy: Schema.string().default('relax'),
  debounceMs: Schema.number().default(200),
  maxSessions: Schema.number().default(64),
  audit: Schema.any().description('审计配置 { retentionDays, maxEntries, logToHost }'),
  metrics: Schema.any().description('指标配置 { stepBufferSize, churnWarnPer20Steps }'),
  statusToolEnabled: Schema.boolean().default(false),
  workspace: Schema.any().description('工作空间策略配置'),
  persistence: Schema.any().description(
    '持久化与缓存配置 { enabled, cacheEnabled, auditEnabled, sessionTtlHours, maxSessionSnapshots, flushDebounceMs }',
  ),
  bridge: Schema.object({
    enabled: Schema.boolean().default(true).description('是否挂载面板 HTTP 桥（需宿主 webServer）'),
    maxBodyBytes: Schema.number().default(262144).description('请求体上限（1024–4194304）'),
    timeoutMs: Schema.number().default(60000).description('单请求超时（100–120000）'),
    writeRatePerSec: Schema.number().default(10).description('写路由令牌桶速率'),
    writeRateBurst: Schema.number().default(20).description('写路由突发容量'),
    readRatePerSec: Schema.number().default(50).description('读路由令牌桶速率'),
    readRateBurst: Schema.number().default(100).description('读路由突发容量'),
  }).description('内嵌面板 HTTP 桥配置（单包统一配置面）'),
}) as unknown as Schema<Config>

interface GatewayHostContext {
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

function extractAgent(payload: unknown): AgentLike | null {
  if (typeof payload !== 'object' || payload === null) return null
  const p = payload as Record<string, unknown>
  const candidate = (p.agent ?? p) as AgentLike
  if (typeof candidate !== 'object' || candidate === null) return null
  if (candidate.ctx || candidate.session || candidate.sessionId || candidate.id) return candidate
  return null
}

/** v1.16：官方 configEditor 持久化会触发 Loader 热重载；模块级种子延续配置修订号，避免旧窗口 If-Match 误命中。 */
let configRevisionSeed = 0

/**
 * 单包插件宿主入口：装配网关核心（宿主事件监听 + `toolGateway` 服务 + 可选 `gateway_status`）
 * 与同包内嵌面板桥（可选 webServer 的 19 条逻辑 `/api/tool-gateway/*` 路由）。
 * 所有宿主能力缺失都按能力探测降级；整个生命周期由单个 `ctx.effect` 统一清理。
 */
export function apply(ctx: Context, config: Config): void {
  const rawConfig: unknown = config
  const host = ctx as unknown as GatewayHostContext
  const tools =
    host.tools ??
    (typeof host.get === 'function'
      ? (host.get('tools', false) as ToolsScopeFace | undefined)
      : undefined)
  const capabilities = detectCapabilities({ tools, on: host.on, get: host.get })
  let agentPresets = resolveAgentPresets(host)
  // v1.23：agentPresets 服务可能晚于网关就绪或在热重载后替换；解析与采集时动态重新探测。
  const getAgentPresets = () => {
    if (!agentPresets) agentPresets = resolveAgentPresets(host)
    return agentPresets
  }
  const ownership = resolveHostOwnershipSources(host)
  const workspaceSource = createHostWorkspaceSource(host)
  const normalized = normalizeConfig(rawConfig ?? {}, DEFAULT_CONFIG)
  const bridgeConfig = normalized.config.bridge
  let debounce: ReturnType<typeof setTimeout> | null = null
  // v1.17：根作用域同步兜底缓存；异步采集（根 ∪ 预设 scope ∪ 活跃 Agent）后整体替换。
  let cachedDefs: HostToolDef[] = readHostToolDefs(tools)
  const liveAgents = new Map<string, AgentLike>()
  let collectTimer: ReturnType<typeof setTimeout> | null = null
  let collectGeneration = 0
  let disposed = false
  // v1.19：宿主插件目录去重签名与上次快照；内容不变时不覆盖 capturedAt，避免面板无谓刷新。
  let catalogSig = ''
  let lastCatalog: HostPluginCatalog = emptyHostPluginCatalog()
  let defsSig = ''
  const opts: GatewayCoreOptions = {
    config: rawConfig ?? normalized.config,
    capabilities,
    initialConfigRevision: ++configRevisionSeed,
    toolsSource: () => cachedDefs,
    hostOn: typeof host.on === 'function' ? host.on.bind(ctx) : undefined,
    hostWorkspaces: workspaceSource,
    resolvePresetId: (agent) => resolveAgentPresetId(getAgentPresets(), agent),
    stateDir: resolveStoreDir(normalized.config.workspace.storeDir, process.env),
    ...(host.logger ? { logSink: host.logger } : {}),
  }
  const core = new GatewayCore(opts)

  const rememberAgent = (agent: AgentLike): boolean => {
    const key = agentKeyOf(agent)
    if (!key) return false
    if (liveAgents.has(key)) {
      liveAgents.set(key, agent)
      return false
    }
    // v1.25：不再按固定 64 截断活跃 Agent 集合；生命周期 disposed 事件负责清理，避免大并发下丢作用域工具。
    liveAgents.set(key, agent)
    return true
  }

  /** v1.17：异步合并采集根 ∪ 预设 scopes ∪ 活跃 Agent 工具；v1.19 同时刷新宿主插件目录。 */
  const collectTools = async (): Promise<void> => {
    if (disposed) return
    const gen = ++collectGeneration
    try {
      // v1.19：每次采集动态解析宿主服务，兼容 pluginInventory / pluginManager 晚于网关就绪的启动时序。
      const catalog = await collectHostPluginCatalog(resolveHostCatalogSources(host))
      if (disposed || gen !== collectGeneration) return
      const nextCatalogSig = JSON.stringify({
        supported: catalog.supported,
        sources: catalog.sources,
        totalHostPlugins: catalog.totalHostPlugins,
        activeHostPlugins: catalog.activeHostPlugins,
        installedHostPlugins: catalog.installedHostPlugins,
        plugins: catalog.plugins,
      })
      if (nextCatalogSig !== catalogSig) {
        catalogSig = nextCatalogSig
        lastCatalog = catalog
        core.setHostPluginCatalog(catalog)
        core.metrics.inc('host_plugin_catalog_updates_total')
      } else if (catalog.capturedAt !== lastCatalog.capturedAt) {
        // 内容不变：保留旧 capturedAt，面板响应保持稳定（防轮询抖动）。
      }
      const catalogHints = catalog.supported
        ? catalog.plugins.map((p) => ({
            pluginId: p.pluginId,
            enabled: p.enabled,
            phase: p.phase,
          }))
        : null
      const res = await collectHostToolDefs({
        tools,
        agentPresets: getAgentPresets(),
        agents: () => [...liveAgents.values()],
        ownership,
        catalog: catalogHints,
      })
      if (disposed || gen !== collectGeneration) return
      core.setHostPresetTools(res.presetTools, res.rootTools)
      if (res.failedScopes > 0)
        core.metrics.inc('pool_scope_failed_total', undefined, res.failedScopes)
      core.metrics.inc('pool_scope_collect_total')
      if (res.defs.length === 0 && cachedDefs.length > 0) {
        core.metrics.inc('pool_collect_empty_skipped_total')
        return
      }
      const nextDefsSig = JSON.stringify(res.defs)
      if (nextDefsSig !== defsSig) {
        defsSig = nextDefsSig
        cachedDefs = res.defs
        core.applyToolDefs(cachedDefs)
        // v1.20：作用域新工具入池后，立即对已施加 restrict 的会话重施约束（封堵未入 deny 名单窗口）
        core.onHostToolsChanged()
      }
    } catch (err) {
      core.metrics.inc('pool_scope_collect_failed_total')
      core.recordError('pool_collect', err)
    }
  }

  const scheduleCollect = (delay = 0): void => {
    if (disposed) return
    if (collectTimer) clearTimeout(collectTimer)
    collectTimer = setTimeout(
      () => {
        collectTimer = null
        void collectTools()
      },
      Math.max(0, delay),
    )
    if (typeof (collectTimer as { unref?: () => void }).unref === 'function')
      (collectTimer as unknown as { unref: () => void }).unref()
  }

  const setup = (): (() => void | Promise<void>) => {
    const disposers: Array<() => void> = []
    // v1.10：预热工作空间/持久化存储加载，冷启动后首个面板/状态请求即可见已落盘档案；
    // v1.25：等待状态加载完成后再首次建池，使磁盘元数据/token 缓存命中。
    const bootstrap = (): void => {
      if (disposed) return
      try {
        core.refreshPoolFromTools()
      } catch (err) {
        // 池初始化失败不阻塞加载：事件到达时会重试
        core.recordError('pool_bootstrap', err)
      }
    }
    void core.ready().then(bootstrap, bootstrap)
    core.log.info('gateway_started', {
      version: core.apiVersion,
      policy: normalized.config.unmanagedPolicy,
      mode: normalized.config.mode,
      bridge: capabilities.webServer === true,
    })
    // v1.17：异步采集预设/活跃 Agent 作用域工具，补齐根作用域不可见的宿主工具（保持启动时序不等待磁盘）
    scheduleCollect(0)
    // v1.19：pluginInventory / pluginManager 可能晚于网关加载；服务就绪或替换时再采集一次
    const onCatalogServiceReady = (service: string): void => {
      if (typeof host.inject !== 'function') return
      try {
        host.inject([service], () => {
          if (!disposed) scheduleCollect(0)
        })
      } catch {
        // 旧宿主无 ctx.inject：由后续 tools/change 或 plugin-manager/changed 驱动刷新
      }
    }
    onCatalogServiceReady('pluginInventory')
    onCatalogServiceReady('pluginManager')
    onCatalogServiceReady('agentPresets')
    if (typeof host.on === 'function') {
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
          if (debounce) clearTimeout(debounce)
          const wait = Math.max(50, Number(core.config().debounceMs) || 200)
          debounce = setTimeout(() => {
            debounce = null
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
          if (typeof (debounce as { unref?: () => void }).unref === 'function')
            (debounce as unknown as { unref: () => void }).unref()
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
    // 提供服务（Cordis 4：ctx.provide(name, value)）
    try {
      if (typeof host.provide === 'function') {
        const d = host.provide('toolGateway', core)
        if (typeof d === 'function') disposers.push(d)
      }
    } catch (err) {
      // 服务名冲突：不阻塞策略运行
      core.recordError('provide_service', err)
    }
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
            name: 'gateway_status',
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
              const e = exec as
                | { agent?: AgentLike; ctx?: { agent?: AgentLike } }
                | null
                | undefined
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
            name: 'gateway_tools',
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
                  description:
                    'Natural-language need or keywords for action=search (max 240 chars).',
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
              const e = exec as
                | { agent?: AgentLike; ctx?: { agent?: AgentLike } }
                | null
                | undefined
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
      if (statusToolDisposer) names.push('gateway_status')
      if (discoveryToolDisposer) names.push('gateway_tools')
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
    syncInternalTools()
    const offConfigUpdated = core.onConfigUpdated(() => {
      syncInternalTools()
    })
    disposers.push(offConfigUpdated)
    // 内嵌面板桥：与核心共用同一实例与生命周期；webServer 缺失或挂载失败只降级 UI，不影响策略。
    try {
      const persistence = createHostConfigPersistence(host)
      const disposeBridge = mountBridge(host, {
        config: bridgeConfig,
        getConfig: () => core.config().bridge,
        getService: () => core as unknown as GatewayServiceFace,
        persistence,
        onHttpError: (info) => {
          core.metrics.inc('http_errors_total', {
            code: info.code,
            status: String(info.status),
          })
          if (info.status >= 500) {
            const fields = {
              rid: info.rid,
              method: info.method,
              path: info.path,
              code: info.code,
              status: info.status,
              ...(info.err !== undefined ? { error: info.err } : {}),
            }
            if (info.err !== undefined)
              core.log.error('http_request_failed', fields, { throttleKey: 'http_500' })
            else core.log.warn('http_request_failed', fields, { throttleKey: `http:${info.code}` })
          }
        },
        onRouteError: (err, path) => {
          core.recordError('bridge_route_register', err, 'GW-E-604')
          core.log.warn(
            'bridge_route_register_failed',
            { path },
            { throttleKey: 'bridge_route_register' },
          )
        },
      })
      if (typeof disposeBridge === 'function') disposers.push(disposeBridge)
    } catch (err) {
      core.recordError('bridge_mount', err, 'GW-E-604')
    }
    return async () => {
      disposed = true
      collectGeneration += 1
      if (debounce) clearTimeout(debounce)
      if (collectTimer) clearTimeout(collectTimer)
      if (statusToolDisposer) statusToolDisposer = disposeTool(statusToolDisposer)
      if (discoveryToolDisposer) discoveryToolDisposer = disposeTool(discoveryToolDisposer)
      for (const d of disposers.reverse()) {
        try {
          d()
        } catch {
          // ignore
        }
      }
      // v1.10：等待核心在途任务与使用统计落盘收敛（Cordis effect 支持 awaitable disposer）
      await core.dispose()
      core.log.info('gateway_stopped')
    }
  }

  if (typeof host.effect === 'function') {
    host.effect(setup, 'dsh-plugin-anicgate')
  } else {
    setup()
  }
}
