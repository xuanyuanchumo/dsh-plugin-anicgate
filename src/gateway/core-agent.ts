/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：Agent 生命周期挂接、降级探测与清理。 */
import type { HookHandlers } from '../host/adapter.js'
import { redactText } from '../shared/redact.js'
import { resolveBase } from '../policy/base.js'
import { type SessionEntry } from '../session/session.js'
import { dedupe } from '../util/text.js'
import type { WorkspaceView } from '../workspace/types.js'
import { type AgentLike, agentKeyOf, PROBE_BASE_MS } from './core-helpers.js'
import { GatewayCorePreStep } from './core-pre-step.js'

export abstract class GatewayCoreAgent extends GatewayCorePreStep {
  /** 由 index.ts 在 agent/created 时调用（可选：提前挂 hook 并在首次模型请求前预置基础可见集）。 */
  onAgentCreated(agent: AgentLike): void {
    if (this.disposed || !this.cfg.enabled) return
    const key = agentKeyOf(agent)
    const entry = this.sessions.ensure(key)
    this.restoreSessionIfPossible(entry)
    this.agentRefs.set(key, agent)
    this.attachAgent(entry, agent)
    const rt = entry.runtime
    this.refreshSessionPreset(entry, agent)
    if (rt.observedHostNames === null) {
      const pre = this.readHostVisibleNames(agent)
      if (pre) {
        rt.observedHostNames = new Set(pre)
        for (const n of pre) rt.seenHostNames.add(n)
        this.captureSessionUniverse(entry, pre)
      }
    } else {
      this.captureSessionUniverse(entry, [...rt.observedHostNames])
    }
    this.primeSessionRestriction(entry, agent)
  }

  /** 记录施加 restrict 后仍可见的隐藏集合成员（host own/include 注册不受 restrict 约束）。 */
  protected refreshHostExemptNames(
    entry: SessionEntry,
    agent: AgentLike,
    visible: ReadonlySet<string>,
    _allNames: readonly string[],
  ): void {
    const names = this.readHostVisibleNames(agent)
    if (names === null) return
    for (const n of names) entry.runtime.seenHostNames.add(n)
    if (entry.runtime.universeKnown && entry.runtime.presetScopeNames !== null) {
      // 实际在作用域中可见的工具（含宿主自有/异步工具）加入预设工作集锚点
      for (const n of names) entry.runtime.presetScopeNames.add(n)
    }
    const exempt = new Set<string>()
    // v1.24：直接按「宿主仍可见且不在期望可见集」判定，不要求它已出现在池/作用域快照中；
    // 修复异步注册或 own/include 工具（如 cua_run_code）可见却被 guard 判 PRESET_SCOPE_BLOCKED。
    for (const n of names) {
      if (!visible.has(n)) exempt.add(n)
    }
    entry.runtime.hostExemptNames = exempt
  }

  /**
   * v1.21：在 agent/created 时预置首次模型请求的 restrict 可见集。
   * 宿主 Driver 在 agent/pre-step 之前就完成 ToolStep 捕获，因此只在 pre-step 施加 restrict
   * 会让每个新会话的第一次请求仍暴露全部工具（单轮问答零收益）。此处按当前池的 base ∪ 内部入口
   * 与工作空间视图预置首步约束并同步 activeSet/baseSet；首次 pre-step 仍以 steps===0 权威重算。
   * 任何失败只计数，不影响 agent 创建（由 pre-step 正常重试）。
   */

  protected primeSessionRestriction(entry: SessionEntry, agent: AgentLike): void {
    if (
      this.cfg.unmanagedPolicy === 'pass-through' ||
      this.effectiveMode() === 'observe-only' ||
      !this.capabilities.restrict ||
      this.adapterDegraded
    )
      return
    const rt = entry.runtime
    // v1.23：PTC 投影会话直通，不预置 restrict（保留宿主预设暴露的 run_code 及程序内绑定工具）。
    if (this.isPtcProjection(entry)) {
      this.markPtcBypass(entry)
      return
    }
    if ((entry.state.steps > 0 && !rt.restoredFromDisk) || rt.restrictionActive) return
    try {
      let pool = this.pool.current()
      if (this.poolVersionChecked !== pool.version) pool = this.refreshPoolFromTools()
      if (pool.names.length === 0) return
      const scopeNames = this.readHostVisibleNames(agent) ?? []
      let sourceNames: string[] = []
      try {
        sourceNames = this.toolsSource?.().map((d) => d.name) ?? []
      } catch {
        // 宿主枚举失败时退回池快照
      }
      const allNames = dedupe([
        ...pool.names,
        ...pool.overflowNames,
        ...sourceNames,
        ...scopeNames,
        ...rt.seenHostNames,
      ])
      if (allNames.length === 0) return
      const fact = this.readWorkspaceFact(agent)
      let view: WorkspaceView | null = null
      try {
        view = this.workspace.resolveFact(fact.raw, fact.source, {
          hostId: fact.hostId,
          sessionId: entry.agentId,
          previousKey: rt.boundKey,
        }).view
      } catch {
        view = null
      }
      const custom = view !== null && view.mode === 'custom'
      const base = resolveBase(pool, this.cfg, {
        universe: this.sessionUniverseFor(entry),
        promoted: [...entry.state.promotedTools],
        excluded: entry.state.deactivated,
        presetTools: this.presetToolsetFor(entry),
      }).baseSet
      const canShow = (n: string): boolean => {
        if (entry.state.denied.has(n)) return false
        if (view?.denied.has(n)) return false
        if (custom && view && !view.allowed.has(n)) return false
        return true
      }
      const visible = new Set<string>()
      // 首步预置与 workspaceStep 首步视图同源：base ∪ pinned(w) ∪ 内部入口
      for (const n of dedupe([...base, ...(view?.pinnedEff ?? []), ...pool.internalNames])) {
        if (entry.state.deactivated?.has(n) && !pool.internalNames.includes(n)) continue
        if (!canShow(n)) continue
        const rec = pool.byName.get(n)
        if (rec) {
          if (!rec.registered) continue
          if (rec.availability !== null && !rec.availability.available) continue
          if (
            this.cfg.unmanagedPolicy === 'deny' &&
            rec.manifestStatus !== 'managed' &&
            !pool.internalNames.includes(n)
          )
            continue
        } else if (!pool.internalNames.includes(n)) continue
        visible.add(n)
      }
      // v1.25：磁盘恢复会话在预置最小可见集时保留其已解锁/反馈激活的活跃工具，避免重启丢状态。
      if (rt.restoredFromDisk) {
        const restoredNames = dedupe([
          ...entry.state.activeSet,
          ...(entry.state.manualActivated ?? []),
          ...(entry.state.feedbackActivated ?? []),
        ])
        for (const n of restoredNames) {
          if (visible.has(n)) continue
          if (entry.state.deactivated?.has(n) && !pool.internalNames.includes(n)) continue
          if (!canShow(n) || !this.isInSessionUniverse(entry, n)) continue
          const rec = pool.byName.get(n)
          if (!rec || !rec.registered) continue
          if (rec.availability !== null && !rec.availability.available) continue
          if (
            this.cfg.unmanagedPolicy === 'deny' &&
            rec.manifestStatus !== 'managed' &&
            !pool.internalNames.includes(n)
          )
            continue
          visible.add(n)
        }
      }
      const res = this.adapter.applyRestriction(agent.ctx?.tools, visible, allNames)
      if (!res.ok) {
        this.metrics.inc('restrict_prime_failed_total')
        return
      }
      this.refreshHostExemptNames(entry, agent, visible, allNames)
      for (const n of allNames) rt.seenHostNames.add(n)
      rt.adapterDisposer = res.dispose
      rt.adapterMode = res.mode
      rt.restrictionActive = true
      rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames)
      rt.appliedDenyKey = this.denyKeyOf(visible, allNames)
      entry.state.adapterMode = res.mode
      entry.state.baseSet = [...base]
      entry.state.activeSet = new Set(visible)
      this.metrics.inc('restrict_primed_total')
      this.persistSessionEntry(entry)
    } catch {
      this.metrics.inc('restrict_prime_failed_total')
    }
  }

  onAgentDisposed(agent: AgentLike): Promise<void> {
    if (this.disposed) return Promise.resolve()
    return this.track(this.runAgentDisposed(agent))
  }

  protected async runAgentDisposed(agent: AgentLike): Promise<void> {
    const key = agentKeyOf(agent)
    const entry = this.sessions.get(key)
    if (!entry) return
    const boundKey = entry.runtime.boundKey
    this.cleanupEntry(entry, 'disposed')
    this.agentRefs.delete(key)
    if (boundKey) {
      this.workspace.releaseSession(entry.agentId)
      try {
        const outcome = await this.workspace.evaluateAutoPull(boundKey, entry.agentId)
        if (outcome.demoted.length > 0)
          this.metrics.inc('auto_pull_demoted_total', undefined, outcome.demoted.length)
      } catch {
        this.metrics.inc('auto_pull_failed_total')
      }
    }
  }

  /**
   * 配置热更新：保留现有视图快照（避免重启前权限空窗）、标记 base 重算、重挂 hook，
   * 并对 enabled=false / observe-only 立即恢复宿主约束。
   * v1.13：不再因任意 workspace 配置变化解冻快照或清空超预算标记；
   * next-session 语义由 frozenView 合并实现，预算状态在下一步按有效视图重算。
   */

  onConfigApplied(_workspaceChanged = false, modeChanged = false): void {
    const observeOnly = !this.cfg.enabled || this.effectiveMode() === 'observe-only'
    if (observeOnly) {
      this.adapterDegraded = false
      this.degradedReason = undefined
      this.probeAttempt = 0
      this.nextProbeAt = 0
      this.restoreAllRestrictions()
    } else {
      // 配置变化后允许立即进行半开重试
      this.nextProbeAt = 0
      // mode 切换：先 restore 旧约束，下一步按新模式重新 apply
      if (modeChanged) this.restoreAllRestrictions()
    }
    for (const entry of this.sessions.list()) {
      entry.state.needBaseResolve = true
      entry.runtime.verifyPending = null
      entry.runtime.mismatchRetries = 0
      if (!observeOnly) entry.runtime.restrictionActive = false
      // hook 集合可能随 guardEnabled/fallbackGuard 变化：重挂一次保证热更新闭环
      try {
        for (const d of entry.runtime.hookDisposers) {
          try {
            d()
          } catch {
            // ignore individual disposer failure
          }
        }
      } catch {
        // ignore
      }
      entry.runtime.hookDisposers = []
      const agent = this.agentRefs.get(entry.agentId)
      if (agent) this.attachAgent(entry, agent)
    }
  }

  protected disposeAdapter(rt: SessionEntry['runtime']): void {
    try {
      rt.adapterDisposer?.()
    } catch {
      // ignore
    }
    rt.adapterDisposer = null
    rt.restrictionActive = false
    rt.appliedUniverseKey = null
    rt.appliedDenyKey = null
    rt.verifyPending = null
  }

  /** 降级/关闭/observe-only 时释放全部会话的宿主 restrict，避免残留约束。 */
  protected restoreAllRestrictions(): void {
    for (const entry of this.sessions.list()) {
      this.disposeAdapter(entry.runtime)
      entry.runtime.adapterMode = 'observe-only'
      entry.state.adapterMode = 'observe-only'
    }
  }

  protected scheduleDegradedProbe(): void {
    this.nextProbeAt = this.now() + PROBE_BASE_MS
  }

  /** 进入适配降级：切换 observe-only、释放既有约束、安排半开探测（60 s 起，倍增至 10 min）。 */
  protected enterDegraded(reason: string, detail: string, code: string = 'GW-E-201'): void {
    const newly = !this.adapterDegraded
    this.adapterDegraded = true
    this.degradedReason = reason
    if (newly) this.probeAttempt = 0
    this.scheduleDegradedProbe()
    this.restoreAllRestrictions()
    if (newly) {
      this.metrics.inc('adapter_degraded_total')
      this.auditLog.push({
        kind: 'adapter_degraded',
        actor: 'system',
        reasonCode: code,
        detail: { reason: redactText(reason, 40), detail: redactText(detail, 60) },
      })
    }
  }

  protected cleanupEntry(entry: SessionEntry, reason: 'disposed' | 'evicted'): void {
    // v1.25：先落快照再移除内存会话；内存淘汰/宿主热重载后可按 agentId 冷恢复。
    this.persistSessionEntry(entry)
    const disposers = entry.runtime.hookDisposers
    entry.runtime.hookDisposers = []
    for (const d of disposers) {
      try {
        d()
      } catch {
        // ignore individual hook disposer failure
      }
    }
    try {
      entry.runtime.adapterDisposer?.()
    } catch {
      // ignore
    }
    entry.runtime.hookDisposers = []
    entry.runtime.adapterDisposer = null
    this.sessions.remove(entry.agentId)
    this.lastDecisions.delete(entry.agentId)
    this.views.delete(entry.agentId)
    this.agentRefs.delete(entry.agentId)
    if (reason === 'evicted') {
      this.metrics.inc('session_evicted_total')
      try {
        this.workspace.releaseSession(entry.agentId)
      } catch {
        // ignore
      }
    }
    this.metrics.inc('session_cleaned_total', { reason })
  }

  protected attachAgent(entry: SessionEntry, agent: AgentLike): void {
    const rt = entry.runtime
    if (rt.hookDisposers.length > 0) return
    const scopeTools = agent.ctx?.tools
    if (!scopeTools) return
    const agentId = entry.agentId
    const isOwnAgent = (other: unknown): boolean => {
      if (!other || typeof other !== 'object') return true
      const candidate = other as AgentLike
      if (!candidate.ctx && !candidate.session && !candidate.sessionId && !candidate.id) return true
      return agentKeyOf(candidate) === agentId
    }
    const handlers: HookHandlers = {
      onHiddenCall: (name, a) =>
        isOwnAgent(a) ? this.hiddenCallVerdict(agentId, name) : { allow: true },
      onVisibleCall: (name, a) => {
        if (isOwnAgent(a)) this.visibleCall(agentId, name)
      },
      onError: (scope, err) => {
        this.metrics.inc(scope === 'guard' ? 'guard_error_total' : 'pre_execute_error_total')
        this.recordError(scope, err)
      },
    }
    rt.hookDisposers = this.adapter.installHooks(scopeTools, handlers, {
      guardEnabled: this.cfg.guardEnabled,
      // v1.42：hostOn 是插件根 ctx 的全局 Cordis 事件；由核心构造函数只订阅一次并按 exec.agent 分派，
      // 禁止每会话重复注册（否则多会话会互相抢占/误判并同步重入宿主）。
      ...(this.hostOn ? { listenPreExecute: false } : {}),
      failClosedOnError: this.cfg.failMode === 'closed',
    })
  }

  /**
   * v1.30：隐藏调用守卫（判定委托 hidden-verdict 纯函数域；核心负责宿主豁免刷新、反馈队列写入、指标与审计）。
   */
}
