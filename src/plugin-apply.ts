/** v1.36：插件宿主入口编排（从 index.ts 拆分）：工具采集、事件桥接、服务/内嵌工具注册、面板桥与优雅清理。 */
import type { Context } from '@deepseek-ai/cordis'
import { agentKeyOf, GatewayCore, type AgentLike, type GatewayCoreOptions } from './gateway/core.js'
import { DEFAULT_CONFIG, normalizeConfig } from './config.js'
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
import { resolveStoreDir } from './workspace/store.js'
import { createInternalToolsSync, INTERNAL_TOOL_NAMES } from './plugin-internal-tools.js'
import { PLUGIN_ID } from './plugin-identity.js'
import { registerHostEvents, type GatewayHostContext } from './plugin-host.js'
import type { Config } from './plugin-schema.js'

let configRevisionSeed = 0

/**
 * 单包插件宿主入口：装配网关核心（宿主事件监听 + `toolGateway` 服务 + 可选 `gateway_status`）
 * 与同包内嵌面板桥（可选 webServer 的 19 条逻辑 `/api/tool-gateway/*` 路由）。
 * 所有宿主能力缺失都按能力探测降级；整个生命周期由单个 `ctx.effect` 统一清理。
 */
export function applyPlugin(ctx: Context, config: Config): void {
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
  const debounceRef: { current: ReturnType<typeof setTimeout> | null } = { current: null }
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
  // v1.36：入口壳化后 exported apply 源码不再内联注册语句，内部工具归属显式绑定到自身插件。
  const internalOwners: Record<string, string> = {
    [INTERNAL_TOOL_NAMES.status]: PLUGIN_ID,
    [INTERNAL_TOOL_NAMES.discovery]: PLUGIN_ID,
  }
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
        internalOwners,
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
    registerHostEvents(
      { host, core, rememberAgent, scheduleCollect, collectTools, debounceRef, liveAgents },
      disposers,
    )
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
    const internalTools = createInternalToolsSync({ core, tools, scheduleCollect })
    internalTools.syncInternalTools()
    const offConfigUpdated = core.onConfigUpdated(() => {
      internalTools.syncInternalTools()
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
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (collectTimer) clearTimeout(collectTimer)
      internalTools.dispose()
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
