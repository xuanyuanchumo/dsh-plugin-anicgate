/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：配置应用/热更新与工具池同步。 */
import type { ToolManifest } from '../contracts.js'
import { normalizeConfig, type Config } from '../config.js'
import { redactText } from '../shared/redact.js'
import type { PoolSnapshot } from '../model/types.js'
import { PoolRegistry, type HostToolDef } from '../pool/pool.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { dedupe } from '../util/text.js'
import { agentKeyOf, sessionIdOf } from './core-helpers.js'
import { GatewayCoreBase } from './core-base.js'

export abstract class GatewayCoreConfigPool extends GatewayCoreBase {
  config(): Config {
    return this.cfg
  }

  configRevisionNumber(): number {
    return this.configRevision
  }

  /** 启动/热更新配置（内部：已校验）。 */
  applyNormalizedConfig(next: Config, revision: number): void {
    const workspaceChanged = JSON.stringify(this.cfg.workspace) !== JSON.stringify(next.workspace)
    const modeChanged = this.effectiveModeOf(this.cfg) !== this.effectiveModeOf(next)
    const prevPersistence = this.cfg.persistence
    this.cfg = next
    this.configRevision = revision
    this.pool.setConfig(next)
    this.onConfigApplied(workspaceChanged, modeChanged)
    this.syncPersistenceConfig(prevPersistence)
  }

  /**
   * v1.28：持久化配置热切换闭环。
   * - 禁用态 → 启用：异步加载磁盘状态（已存在的活跃会话以内存为准，不回盖）；
   * - 启用 → 禁用：先把已累积的脏状态尽力落盘一次，再停止后续写盘；
   * - cacheEnabled / auditEnabled 热开启：从已加载状态生效，避免必须重启。
   */

  protected syncPersistenceConfig(prev: Config['persistence']): void {
    if (this.disposed) return
    const next = this.cfg.persistence
    if (next.enabled && !this.persistenceLoaded && !this.persistenceLoading) {
      void this.track(this.initPersistence())
      return
    }
    if (!next.enabled && prev.enabled && this.persistenceLoaded && this.stateStore) {
      void this.track(
        this.stateStore.flush().catch((err: unknown) => {
          this.metrics.inc('state_flush_failed_total')
          this.recordError('state_flush', err)
        }),
      )
      return
    }
    if (!next.enabled || !this.persistenceLoaded || !this.stateStore) return
    if (next.cacheEnabled && !prev.cacheEnabled) {
      const cache = this.stateStore.getPoolCache()
      if (cache) this.pool.loadCache(cache)
    }
    if (next.auditEnabled && !prev.auditEnabled) {
      // 热开启审计落盘：合并内存审计与加载时的磁盘审计，避免任一方向相互覆盖。
      try {
        const restored = this.auditLog.restore([
          ...this.auditLog.allEvents(),
          ...this.stateStore.getAudit(),
        ])
        if (restored > 0) this.metrics.inc('audit_restored_total', undefined, restored)
      } catch (err) {
        this.recordError('audit_restore', err)
      }
    }
  }

  /** v1.9：dispatch-proxy 尚未实现（v2.0 路线），执行层明确回退为 scope-restrict，避免状态与实际不一致。 */
  protected effectiveModeOf(cfg: Config): 'scope-restrict' | 'observe-only' {
    return cfg.mode === 'observe-only' ? 'observe-only' : 'scope-restrict'
  }

  effectiveMode(): 'scope-restrict' | 'observe-only' {
    return this.effectiveModeOf(this.cfg)
  }

  /** 面板 PUT /config：合并→校验→应用；返回错误路径列表（失败不改动）。 */
  patchConfig(patch: unknown): {
    ok: boolean
    errors: string[]
    config?: Config
    warnings?: string[]
  } {
    const prevStoreDir = this.cfg.workspace.storeDir
    const prevConfig = this.cfg
    const res = normalizeConfig(patch, this.cfg)
    if (!res.ok) return { ok: false, errors: res.errors }
    this.configRevision += 1
    this.applyNormalizedConfig(res.config, this.configRevision)
    this.auditLog.push({
      kind: 'config_updated',
      actor: 'user',
      detail: { revision: this.configRevision },
    })
    const warnings: string[] = []
    if (prevStoreDir !== res.config.workspace.storeDir) {
      warnings.push('WORKSPACE_STORE_DIR_RESTART_REQUIRED')
      this.auditLog.push({
        kind: 'config_restart_required',
        actor: 'system',
        detail: { field: 'workspace.storeDir' },
      })
    }
    try {
      this.cfgApplyHook?.(res.config)
    } catch {
      this.metrics.inc('config_apply_hook_failed_total')
    }
    const hooks = this.configUpdatedHooks.slice()
    for (const hook of hooks) {
      try {
        hook(res.config, prevConfig)
      } catch {
        this.metrics.inc('config_apply_hook_failed_total')
      }
    }
    return {
      ok: true,
      errors: [],
      config: res.config,
      ...(warnings.length > 0 ? { warnings } : {}),
    }
  }

  /** v1.9：订阅热更新后的配置（用于 statusToolEnabled 等需要动态注册/注销宿主能力的字段）。 */
  onConfigUpdated(fn: (next: Config, prev: Config) => void): () => void {
    this.configUpdatedHooks.push(fn)
    return () => {
      const i = this.configUpdatedHooks.indexOf(fn)
      if (i >= 0) this.configUpdatedHooks.splice(i, 1)
    }
  }

  // —— 插件可见：声明与可用性 ——

  declare(manifest: ToolManifest): () => void {
    const dispose = this.pool.declare(manifest)
    this.metrics.inc('manifest_declared_total')
    if (this.cfg.statusToolEnabled) this.refreshPoolFromTools()
    return dispose
  }

  reportAvailability(report: Parameters<PoolRegistry['reportAvailability']>[0]): () => void {
    return this.pool.reportAvailability(report)
  }

  reportAvailabilityBatch(
    reports: Parameters<PoolRegistry['reportAvailabilityBatch']>[0],
  ): () => void {
    return this.pool.reportAvailabilityBatch(reports)
  }

  /** v1.13：index.ts 收到 tools/change 时标记事件通道已生效，关闭每步轮询兜底。 */
  noteToolsChange(): void {
    this.toolsChangeSeen = true
  }

  /** 宿主无 tools/change 或事件尚未到达时，按 50 ms 节流在 pre-step 比对一次池快照。 */
  protected pollPoolIfDue(): void {
    const now = this.now()
    if (this.toolsPollAt !== null && now - this.toolsPollAt < 50) return
    this.toolsPollAt = now
    this.metrics.inc('pool_poll_total')
    this.refreshPoolFromTools()
  }

  /**
   * v1.13：消费宿主 session/event(workspace-root/change) 提示位（GW-FR-023）。
   * 每步解析仍直接读取 workingDirectory/header.cwd 兜底；事件仅作下一步刷新标记与可观测计数。
   */

  onSessionEvent(session: unknown, event: unknown): void {
    if (this.disposed) return
    const ev = event as { type?: unknown } | null | undefined
    if (!ev || typeof ev !== 'object' || ev.type !== 'workspace-root/change') return
    this.metrics.inc('workspace_root_change_events_total')
    const sid = sessionIdOf(session)
    if (!sid) return
    let matched = false
    for (const entry of this.sessions.list()) {
      const agent = this.agentRefs.get(entry.agentId)
      if (entry.agentId !== sid && (!agent || agentKeyOf(agent) !== sid)) continue
      entry.runtime.workspaceRootPending = true
      matched = true
    }
    if (!matched) this.metrics.inc('workspace_root_change_unmatched_total')
  }

  /** 从宿主 tools.getAll() 拉取定义并重建池（异常保留旧快照）。 */
  refreshPoolFromTools(): PoolSnapshot {
    if (this.toolsSource) {
      try {
        const defs = this.toolsSource()
        this.pool.rebuild(defs)
        this.observeHostDefs(defs)
      } catch (err) {
        this.metrics.inc('pool_rebuild_failed_total')
        this.recordError('pool_rebuild', err, 'GW-E-201')
        this.auditLog.push({
          kind: 'pool_rebuild_failed',
          actor: 'system',
          reasonCode: 'GW-E-201',
          detail: { error: redactText(err, 60) },
        })
      }
    }
    this.sweepPending()
    this.poolVersionChecked = this.pool.current().version
    return this.pool.current()
  }

  /**
   * v1.17：应用异步采集合并后的完整工具定义（根 ∪ 预设作用域 ∪ 活跃 Agent）。
   * index.ts 在启动/tools/change/agent 生命周期事件后调用；核心内部同步路径仍走 toolsSource 缓存。
   */

  applyToolDefs(defs: readonly HostToolDef[]): PoolSnapshot {
    if (this.disposed) return this.pool.current()
    try {
      this.pool.rebuild(defs)
      this.observeHostDefs(defs)
    } catch (err) {
      this.metrics.inc('pool_rebuild_failed_total')
      this.recordError('pool_rebuild', err, 'GW-E-201')
      this.auditLog.push({
        kind: 'pool_rebuild_failed',
        actor: 'system',
        reasonCode: 'GW-E-201',
        detail: { error: redactText(err, 60) },
      })
    }
    this.sweepPending()
    this.poolVersionChecked = this.pool.current().version
    return this.pool.current()
  }

  /** v1.20：同步网关内部工具名（如 gateway_tools/gateway_status），始终优先常驻。 */
  setInternalTools(names: readonly string[]): void {
    if (this.disposed) return
    this.pool.setInternalTools(names)
  }

  /**
   * v1.22：更新宿主 Agent Preset → 作用域工具名映射（由 index.ts 异步采集后调用）。
   * 仅保留合法 presets id / 工具名并限制数量；映射变化时让会话在下一步按新作用域重算基础集。
   */

  setHostPresetTools(
    map: Record<string, readonly string[]> | null | undefined,
    rootTools?: readonly string[] | null,
  ): void {
    if (this.disposed) return
    const next: Record<string, string[]> = {}
    if (map && typeof map === 'object') {
      for (const id of Object.keys(map).slice(0, 64)) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) continue
        const raw = map[id]
        if (!Array.isArray(raw)) continue
        next[id] = dedupe(
          raw.filter((n): n is string => typeof n === 'string' && TOOL_NAME_RE.test(n)),
        ).slice(0, 512)
      }
    }
    const nextRoot = new Set(
      Array.isArray(rootTools)
        ? rootTools
            .filter((n): n is string => typeof n === 'string' && TOOL_NAME_RE.test(n))
            .slice(0, 512)
        : [],
    )
    const sameRoot =
      nextRoot.size === this.hostRootTools.size &&
      [...nextRoot].every((n) => this.hostRootTools.has(n))
    const prevPresetTools = this.hostPresetTools
    if (JSON.stringify(next) === JSON.stringify(prevPresetTools) && sameRoot) return
    this.hostPresetTools = next
    this.hostRootTools = nextRoot
    if (!this.cfg.presetAwareEnabled) return
    for (const entry of this.sessions.list()) {
      const id = entry.runtime.presetId
      const nextTools = id !== null ? next[id] : undefined
      const presetChanged =
        id !== null &&
        nextTools !== undefined &&
        JSON.stringify(nextTools) !== JSON.stringify(prevPresetTools[id])
      const universeChanged = !sameRoot && entry.runtime.universeKnown
      if (!presetChanged && !universeChanged) continue
      entry.state.needBaseResolve = true
      // v1.29：预设官方工具集是首步最小常驻集的一部分；映射在 agent/created 预置之后才到达时，
      // 必须在首个 pre-step 前撤旧约束并按新预设工具集重预置，避免首请求缺省预设工具（如 pwsh → NOT_ACTIVE）。
      if (!presetChanged || entry.state.steps > 0) continue
      const rt = entry.runtime
      if (rt.presetScopeNames !== null) for (const n of nextTools ?? []) rt.presetScopeNames.add(n)
      const agent = this.agentRefs.get(entry.agentId)
      if (!agent) continue
      if (
        this.cfg.unmanagedPolicy === 'pass-through' ||
        this.effectiveMode() === 'observe-only' ||
        !this.capabilities.restrict ||
        this.adapterDegraded
      )
        continue
      if (rt.restrictionActive) this.disposeAdapter(rt)
      this.primeSessionRestriction(entry, agent)
      if (rt.restrictionActive) this.metrics.inc('preset_toolset_reprime_total')
    }
  }
}
