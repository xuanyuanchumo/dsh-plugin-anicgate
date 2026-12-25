/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：预设作用域与工具变更观测。 */
import { isOpenAdmission } from '../config.js'
import { type HostToolDef } from '../pool/pool.js'
import {
  derivePresetToolset,
  deriveSessionUniverse,
  isPresetAwareActive,
  isPresetToolsetBaseEnabled,
  isPtcProjectionModel,
  type PresetScopeSources,
} from './preset-scope.js'
import { type SessionEntry } from '../session/session.js'
import { type AgentLike } from './core-helpers.js'
import { GatewayCoreConfigPool } from './core-config-pool.js'

export abstract class GatewayCorePreset extends GatewayCoreConfigPool {
  /** v1.30：组装预设作用域纯函数域输入（宿主作用域快照 + 内部入口 + 开关）。 */
  protected presetSources(): PresetScopeSources {
    return {
      presetAwareEnabled: this.cfg.presetAwareEnabled,
      hasPresetResolver: this.resolvePresetId !== undefined,
      hostPresetTools: this.hostPresetTools,
      hostRootTools: this.hostRootTools,
      internalNames: this.pool.current().internalNames,
    }
  }

  /** v1.22：宿主是否具备预设感知条件（委托 preset-scope 纯函数域）。 */
  protected presetAwareActive(): boolean {
    return isPresetAwareActive(this.presetSources())
  }

  /** v1.29：会话 Agent Preset 包含的官方工具集（最小常驻集锚点，委托 preset-scope 纯函数域）。 */
  protected presetToolsetFor(entry: SessionEntry): string[] {
    return derivePresetToolset(entry.runtime, this.presetSources())
  }

  /** v1.29：当前配置下是否启用「预设官方工具集作为最小常驻集」（open 准入 + progressive + 开关开启）。 */
  protected presetToolsetBaseActive(): boolean {
    return isPresetToolsetBaseEnabled(this.cfg)
  }

  /** v1.22：解析并更新会话预设 id；返回是否发生变化。 */
  protected refreshSessionPreset(entry: SessionEntry, agent: AgentLike): boolean {
    if (!this.resolvePresetId) return false
    let id: string | null = null
    try {
      id = this.resolvePresetId(agent)
    } catch {
      id = null
    }
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) return false
    if (entry.runtime.presetId === id) return false
    // DSH 在会话启动后锁定预设；已启动会话仅补全空值，不中途切换工作集。
    if (entry.state.steps > 0 && entry.runtime.presetId !== null) return false
    entry.runtime.presetId = id
    entry.state.needBaseResolve = true
    return true
  }

  /** v1.23：进入 PTC 直通状态（只记一次指标与审计，幂等）。 */
  protected markPtcBypass(entry: SessionEntry): void {
    if (entry.runtime.ptcBypass) return
    entry.runtime.ptcBypass = true
    this.metrics.inc('preset_ptc_bypass_total')
    this.auditLog.push({
      kind: 'preset_ptc_bypass',
      actor: 'policy',
      detail: { preset: entry.runtime.presetId ?? '' },
    })
  }

  /** v1.22：记录首次 restrict 前 Agent 真实可见工具（预设感知工作集锚点）。 */
  protected captureSessionUniverse(entry: SessionEntry, names: readonly string[]): void {
    if (!this.presetAwareActive()) return
    const rt = entry.runtime
    if (!rt.universeKnown || rt.presetScopeNames === null) {
      rt.presetScopeNames = new Set(names)
      rt.universeKnown = true
      // 首次捕获后再判定一次 PTC 投影（agent/created 在无 restrict 预置场景下也能及时标记直通）。
      if (this.isPtcProjection(entry)) this.markPtcBypass(entry)
    } else {
      for (const n of names) rt.presetScopeNames.add(n)
    }
  }

  /**
   * v1.23：判定会话是否为 PTC 投影（预设专属工具仅 `run_code` 程序入口；委托 preset-scope 纯函数域）。
   */

  protected isPtcProjection(entry: SessionEntry): boolean {
    return isPtcProjectionModel(entry.runtime, this.presetSources())
  }

  /**
   * v1.22：计算会话预设真实作用域（委托 preset-scope 纯函数域）；null 表示不做预设过滤。
   */

  protected sessionUniverseFor(entry: SessionEntry): ReadonlySet<string> | null {
    return deriveSessionUniverse(entry.runtime, this.presetSources())
  }

  /** v1.22：工具是否在本会话预设作用域内（无作用域过滤时恒为真）。 */
  protected isInSessionUniverse(entry: SessionEntry, name: string): boolean {
    const universe = this.sessionUniverseFor(entry)
    if (universe === null) return true
    if (universe.has(name)) return true
    return this.pool.current().internalNames.includes(name)
  }

  /**
   * v1.22：宿主 `agent-preset/selected` 事件回调（会话在首次启动前切换/确认预设）。
   * 首步前若已按旧预设预置 restrict，则撤销后按新预设的全量可见工具重新捕获并预置。
   */

  onAgentPresetSelected(sessionId: string, presetId: string): void {
    if (this.disposed || !this.cfg.enabled) return
    if (typeof presetId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(presetId)) return
    const entry =
      this.sessions.get(sessionId) ??
      this.sessions.list().find((e) => e.index === sessionId || e.agentId === sessionId)
    if (!entry || entry.runtime.presetId === presetId) return
    if (entry.state.steps > 0 && entry.runtime.presetId !== null) return
    this.metrics.inc('preset_selected_total')
    const rt = entry.runtime
    if (entry.state.steps === 0) {
      const agent = this.agentRefs.get(entry.agentId)
      if (rt.restrictionActive) {
        this.disposeAdapter(rt)
        rt.restrictionActive = false
        rt.appliedDenyKey = null
        rt.appliedUniverseKey = null
      }
      rt.presetId = presetId
      rt.observedHostNames = null
      rt.hostExemptNames.clear()
      rt.seenHostNames.clear()
      rt.presetScopeNames = null
      rt.universeKnown = false
      rt.ptcBypass = false
      rt.callCounts.clear()
      rt.verifyPending = null
      entry.state.baseSet = []
      entry.state.activeSet = new Set()
      entry.state.promotedTools = new Set()
      entry.state.deactivated = new Set()
      entry.state.manualActivated = new Set()
      entry.state.feedbackActivated = new Set()
      entry.state.effectiveToolBudget = 0
      entry.state.effectiveTokenBudget = 0
      entry.state.overBudget = false
      entry.state.needBaseResolve = true
      entry.state.basePoolVersion = -1
      if (agent) {
        const pre = this.readHostVisibleNames(agent)
        if (pre) {
          rt.observedHostNames = new Set(pre)
          for (const n of pre) rt.seenHostNames.add(n)
          this.captureSessionUniverse(entry, pre)
        }
        this.primeSessionRestriction(entry, agent)
      }
    } else {
      rt.presetId = presetId
      entry.state.needBaseResolve = true
    }
  }

  /**
   * v1.20：宿主工具全集变化后（tools/change / 异步作用域采集完成），对已施加 restrict 的活跃会话
   * 立即重施约束。避免新注册工具在下一步前处于 deny 名单之外而泄漏可见；universeKey 去重防事件回环。
   */

  onHostToolsChanged(): void {
    if (this.disposed || !this.cfg.enabled) return
    if (this.effectiveMode() === 'observe-only' || this.adapterDegraded) return
    for (const entry of this.sessions.list()) {
      const rt = entry.runtime
      if (rt.ptcBypass) continue
      const agent = this.agentRefs.get(entry.agentId)
      if (!agent) continue
      if (!rt.restrictionActive) {
        // v1.24：恢复/重挂载会话在首个 pre-step 前尚无约束时，宿主工具变化即同步预置最小约束
        if (isOpenAdmission(this.cfg) && entry.state.steps === 0 && !rt.restrictionActive)
          this.primeSessionRestriction(entry, agent)
        continue
      }
      const key = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames)
      if (rt.appliedUniverseKey === key) continue
      const view = this.views.get(entry.agentId) ?? null
      try {
        const ok = this.applyVisibility(entry, agent, view)
        if (ok) this.metrics.inc('restrict_reapplied_total')
      } catch {
        this.metrics.inc('restrict_reapply_failed_total')
      }
    }
  }

  /** v1.20：观测宿主定义中的 guidance 可读性与 deferLoading（首见记指标，不改变策略）。 */
  protected observeHostDefs(defs: readonly HostToolDef[]): void {
    for (const d of defs) {
      if (!d || typeof d.name !== 'string') continue
      if (d.deferLoading === true && !this.deferredSeen.has(d.name)) {
        this.deferredSeen.add(d.name)
        this.metrics.inc('defer_loading_observed')
      }
      if (d.guidanceUnreadable === true && !this.guidanceUnreadableSeen.has(d.name)) {
        this.guidanceUnreadableSeen.add(d.name)
        this.metrics.inc('guidance_unmeasured_total')
      }
    }
    if (this.deferredSeen.size > 0) this.capabilities.deferLoading = true
  }

  protected sweepPending(): void {
    const removed = this.pool.sweepPending()
    if (removed > 0) this.metrics.inc('manifest_pending_expired_total', undefined, removed)
  }

  // —— 宿主事件接入（index.ts 调用） ——
}
