/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：pre-step 评估主流程。 */
import { isOpenAdmission } from '../config.js'
import type { SessionState, StepContext } from '../model/types.js'
import { decideStep } from '../policy/decide.js'
import { sessionRefOf } from '../shared/session-ref.js'
import { type ResolvedWorkspace } from '../workspace/manager.js'
import { mergeDeferredWorkspaceView } from '../workspace/view.js'
import type { WorkspaceView } from '../workspace/types.js'
import { type AgentLike, agentKeyOf, deriveStepKey, extractMessageText } from './core-helpers.js'
import { GatewayCorePreset } from './core-preset.js'

export abstract class GatewayCorePreStep extends GatewayCorePreset {
  onPreStep(agent: AgentLike, payload?: Record<string, unknown>): Promise<void> {
    if (this.disposed) return Promise.resolve()
    return this.track(this.runPreStep(agent, payload))
  }

  protected async runPreStep(agent: AgentLike, payload?: Record<string, unknown>): Promise<void> {
    if (this.disposed || !this.cfg.enabled) return
    const started = performance.now()
    await this.init()
    if (this.disposed) return
    const key = agentKeyOf(agent)
    const entry = this.sessions.ensure(key)
    this.restoreSessionIfPossible(entry)
    this.agentRefs.set(key, agent)
    this.sessions.touch(entry)
    const stepKey = deriveStepKey(payload)
    // 幂等（12 A5 [0]）：同一 turn:step 重复触发直接返回，不递增 steps/冷却、不重复记账
    if (stepKey && entry.state.lastStepKey === stepKey) {
      this.metrics.inc('pre_step_duplicate_total')
      return
    }
    this.attachAgent(entry, agent)
    // v1.22：解析/刷新会话预设 id（旧宿主/测试替身缺解析器时自然为 null）
    this.refreshSessionPreset(entry, agent)
    // v1.24：open 默认准入下恢复会话/热重载后的首个 pre-step 在决策前先预置最小约束，
    // 避免首步短暂暴露全量工具（legacy-cap 保留旧路径，由 onAgentCreated/决策后施加）
    if (
      isOpenAdmission(this.cfg) &&
      !entry.runtime.restrictionActive &&
      (entry.state.steps === 0 || entry.runtime.restoredFromDisk)
    )
      this.primeSessionRestriction(entry, agent)
    // 未收到 agent/created（旧宿主或外部构造）时，在首步施加约束前补齐宿主可见快照
    if (entry.runtime.observedHostNames === null) {
      const pre = this.readHostVisibleNames(agent)
      if (pre) {
        entry.runtime.observedHostNames = new Set(pre)
        for (const n of pre) entry.runtime.seenHostNames.add(n)
        this.captureSessionUniverse(entry, pre)
      }
    } else if (!entry.runtime.universeKnown) {
      // 先于预置捕获的旧路径：用既有快照补齐预设工作集锚点
      this.captureSessionUniverse(entry, [...entry.runtime.observedHostNames])
    }

    // 池版本变化或首步重建；宿主无 tools/change 或事件尚未到达时启用 50 ms 节流轮询兜底（GW-FR-001 / 12 A1）
    if (this.poolVersionChecked !== this.pool.current().version || entry.state.steps === 0) {
      this.refreshPoolFromTools()
    } else {
      if (this.pool.pendingCount() > 0) this.sweepPending()
      if (!this.capabilities.toolsChange || !this.toolsChangeSeen) this.pollPoolIfDue()
    }

    // —— v1.23：PTC 投影直通判定（在 verify/apply 之前处理，避免误裁剪 run_code 或阻断程序内绑定工具） ——
    const ptcBypass = entry.runtime.ptcBypass || this.isPtcProjection(entry)
    const wasPtcBypass = entry.runtime.ptcBypass
    if (ptcBypass) {
      if (entry.runtime.restrictionActive || entry.runtime.adapterDisposer)
        this.disposeAdapter(entry.runtime)
      this.markPtcBypass(entry)
      entry.runtime.adapterMode = null
      entry.state.adapterMode = null
      entry.runtime.mismatchRetries = 0
    } else if (wasPtcBypass) {
      entry.runtime.ptcBypass = false
      entry.state.needBaseResolve = true
    }

    // E-03：校验上一步 restrict 是否与宿主可见集一致（保守：仅在宿主返回非全量视图时比对）
    this.verifyAppliedSet(agent, entry)

    const pool = this.pool.current()
    const fact = this.readWorkspaceFact(agent)
    let ws: ResolvedWorkspace
    try {
      ws = this.workspace.resolveFact(fact.raw, fact.source, {
        hostId: fact.hostId,
        sessionId: entry.agentId,
        previousKey: entry.runtime.boundKey,
      })
    } catch {
      ws = this.workspace.resolveFact(null, 'none', {
        sessionId: entry.agentId,
        previousKey: entry.runtime.boundKey,
      })
      this.metrics.inc('workspace_resolve_failed_total')
    }
    // —— workspaceStep（12 A14）：首步/切换冻结快照；收紧即时、放宽下个会话 ——
    const state = entry.state
    const rt = entry.runtime
    const firstStep = !rt.snapshotFrozen
    const switched = state.workspaceKey !== ws.keyString
    const refreezeNow =
      !firstStep &&
      !switched &&
      (ws.view.mode !== 'custom' ||
        (state.workspaceRevision !== ws.view.revision &&
          ((this.cfg.workspace.applyMode === 'immediate' && ws.profile) || ws.profile === null)))
    const freezeView = (view: WorkspaceView): void => {
      rt.frozenView = view
      rt.frozenAvailable = new Set(pool.availableNames)
      rt.snapshotWorkspaceRevision = view.revision
    }
    let effectiveView: WorkspaceView
    let wsPatch: Partial<SessionState> = {}
    if (firstStep || switched) {
      effectiveView = ws.view
      freezeView(effectiveView)
      wsPatch = {
        workspaceKey: ws.keyString,
        pinnedSnapshot: ws.view.mode === 'custom' ? [...ws.view.pinnedEff] : [],
        workspaceRevision: ws.view.revision,
        cooldownRemaining: 0,
      }
      if (!firstStep && switched) {
        // 目录切换（P-08）：decideStep [2.2] 丢弃旧空间解锁集并仅保留新 seed；[3] 剔除范围外与未纳管项
        this.metrics.inc('workspace_switches_total')
        this.auditLog.push({
          kind: 'workspace_switched',
          actor: 'policy',
          workspace: ws.index ?? undefined,
        })
      }
    } else if (refreezeNow) {
      // v1.11/v1.13：applyMode=immediate、档案删除/恢复 inherit 时下一步同步快照；
      // v1.12 的普通配置热更新不再解冻快照，避免无关 workspace 配置改动导致 next-session 语义被绕过。
      effectiveView = ws.view
      freezeView(effectiveView)
      wsPatch = {
        pinnedSnapshot: ws.view.mode === 'custom' ? [...ws.view.pinnedEff] : [],
        workspaceRevision: ws.view.revision,
      }
    } else {
      const frozen = rt.frozenView
      effectiveView =
        frozen && ws.view.mode === 'custom'
          ? mergeDeferredWorkspaceView(
              frozen,
              ws.view,
              rt.frozenAvailable ?? new Set(pool.availableNames),
              pool,
              this.cfg,
            )
          : ws.view
    }
    if (rt.workspaceRootPending) {
      rt.workspaceRootPending = false
      this.metrics.inc('workspace_root_change_refreshed_total')
    }
    this.views.set(key, effectiveView)

    // 半开探测：降级后仅在退避到期时重试 restrict；成功恢复 scope-restrict 并审计 adapter_restored
    // 探测会更新 entry.state.adapterMode，因此须在构造 prepared 之前执行，避免旧快照覆盖
    let probed = false
    if (this.adapterDegraded && this.cfg.enabled && this.effectiveMode() !== 'observe-only') {
      if (this.now() >= this.nextProbeAt)
        probed = this.tryProbeDegraded(agent, entry, effectiveView)
    }
    const prepared: SessionState = {
      ...entry.state,
      ...wsPatch,
      workspaceOverBudget: effectiveView.overBudget,
    }

    const msg = extractMessageText(payload?.messages)
    let userText = ''
    if (typeof payload?.userText === 'string') userText = payload.userText
    else if (typeof payload?.text === 'string') userText = payload.text
    const texts = userText ? [...msg.texts, userText] : msg.texts
    const wsFacts = ws.key
      ? ws.key.canonical
          .split('/')
          .filter((s) => s.length >= 2)
          .slice(-4)
      : []
    const ref = sessionRefOf(entry.agentId)
    const sessionToolset = ref ? this.sessionOverrideOf(ref) : null
    const ctx: StepContext = {
      stepKey,
      messages: texts,
      workspaceFacts: wsFacts,
      now: this.now(),
      ptc: Boolean(payload?.ptc || payload?.ptcActive),
      workspaceView: effectiveView,
      workspaceSwitched: !firstStep && switched,
      presetUniverse: this.sessionUniverseFor(entry),
      presetTools: this.presetToolsetFor(entry),
      sessionToolset,
    }
    const t0 = performance.now()
    const decision = decideStep({ state: prepared, pool, texts, cfg: this.cfg, ctx })
    this.metrics.observe('filter_ms', performance.now() - t0)
    this.metrics.observe('step_ms', performance.now() - started)

    const merged: SessionState = { ...prepared, ...decision.nextState }
    if (ptcBypass) {
      // 直通模式不裁剪宿主预设自身可见工具（run_code + 根工具等），仅维护只读观测集合供状态投影。
      const visibleNow = this.readHostVisibleNames(agent) ?? []
      const hostVisible = new Set<string>()
      for (const n of [...(rt.presetScopeNames ?? []), ...visibleNow]) {
        if (pool.byName.get(n)?.registered) hostVisible.add(n)
      }
      for (const n of pool.internalNames) {
        if (pool.byName.get(n)?.registered) hostVisible.add(n)
      }
      merged.baseSet = []
      merged.activeSet = hostVisible
      merged.suspended = new Set()
      merged.feedbackQueue = []
      merged.promotedTools = new Set()
      merged.effectiveToolBudget = 0
      merged.effectiveTokenBudget = 0
      merged.overBudget = false
      merged.cooldownRemaining = 0
      merged.needBaseResolve = false
      merged.lastChange = { step: merged.steps, reasons: [], blocked: [], at: this.now() }
      merged.appliedNames = null
      merged.appliedFingerprint = null
      merged.fingerprintChanges = state.fingerprintChanges
      merged.cacheHitStreak = 0
      this.metrics.inc('ptc_bypass_steps_total')
    }
    const effectiveChanged = !ptcBypass && decision.changed
    entry.state = merged
    this.lastDecisions.set(key, decision)

    // —— 适配层：可见集变化时重施 restrict；降级中仅由半开探测恢复 ——
    // v1.9：半开探测成功即视为已应用当前状态（修复恢复后 appliedFingerprint 永久滞留旧值）
    const needsApply =
      !ptcBypass &&
      !this.adapterDegraded &&
      (effectiveChanged ||
        firstStep ||
        switched ||
        !rt.restrictionActive ||
        rt.appliedUniverseKey !==
          this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames) ||
        rt.adapterMode !== this.effectiveMode())
    let applied = probed
    if (needsApply) applied = this.applyVisibility(entry, agent, effectiveView)
    // 失败/降级不提交 applied* / 指纹统计（12 A6）：仅在真正需要应用却失败、或降级中探测未恢复时回滚，
    // 避免正常缓存命中步被误回滚，也避免降级多步期间每步重复判定指纹变化
    const applyFailed = (needsApply && !applied) || (this.adapterDegraded && !probed)
    if (applyFailed && this.effectiveMode() !== 'observe-only') {
      merged.appliedFingerprint = state.appliedFingerprint
      merged.appliedNames = state.appliedNames ? [...state.appliedNames] : null
      merged.fingerprintChanges = state.fingerprintChanges
      merged.cacheHitStreak = state.cacheHitStreak
    }
    rt.snapshotFrozen = true
    rt.pendingReconcile = false
    rt.boundKey = ws.keyString
    rt.boundIndex = ws.index
    rt.boundSource = ws.source
    rt.lastObservedCanonical = ws.key?.canonical ?? null

    // —— 审计与指标 ——
    this.metrics.inc('steps_total')
    if (effectiveChanged) {
      this.metrics.inc('active_set_changed_total')
      this.metrics.inc('unlock_total', undefined, decision.diff.added.length)
      this.metrics.inc('lock_total', undefined, decision.diff.removed.length)
      this.auditLog.push({
        kind: 'active_set_changed',
        actor: 'policy',
        workspace: ws.index ?? undefined,
        detail: {
          added: decision.diff.added.length,
          removed: decision.diff.removed.length,
          reasons: decision.reasons.map((r) => r.type).join(','),
        },
      })
    }
    if (
      decision.nextState.cacheHitStreak !== undefined &&
      decision.nextState.cacheHitStreak > (state.cacheHitStreak ?? 0)
    )
      this.metrics.inc('fingerprint_cache_hit_total')
    if (decision.blocked.length > 0)
      this.metrics.inc('tools_blocked_total', undefined, decision.blocked.length)
    if (decision.warnings.includes('TOKEN_WARN')) this.metrics.inc('token_warn_total')
    if (decision.warnings.includes('EMPTY_BASE_FALLBACK'))
      this.metrics.inc('empty_base_fallback_total')
    const unmanagedReconciled = decision.reasons.filter(
      (r) => r.type === 'unmanaged_reconcile',
    ).length
    if (unmanagedReconciled > 0)
      this.metrics.inc('unmanaged_reconciled_total', undefined, unmanagedReconciled)
    if (decision.reasons.some((r) => r.type === 'workspace_reconcile'))
      this.auditLog.push({
        kind: 'workspace_reconciled',
        actor: 'policy',
        workspace: ws.index ?? undefined,
        detail: { reason: 'step' },
      })
    const stepVisible = this.visibleSetOf(merged, effectiveView, pool)
    let stepTokens = 0
    for (const n of stepVisible) stepTokens += pool.byName.get(n)?.tokens ?? 0
    this.stepBuffer.record(
      {
        changed: effectiveChanged,
        visible: stepVisible.size,
        tokens: stepTokens,
        fingerprint: merged.appliedFingerprint ?? '',
        added: decision.diff.added.length,
        removed: decision.diff.removed.length,
        blocked: decision.blocked.length,
        candidates: decision.candidates.length,
        ...(ws.index ? { workspace: ws.index } : {}),
      },
      (info) => {
        this.metrics.inc('churn_warning_total')
        this.auditLog.push({
          kind: 'churn_warning',
          actor: 'policy',
          workspace: ws.index ?? undefined,
          detail: { changes: info.changes, threshold: info.threshold, window: info.window },
        })
        this.log.warn('churn_warning', { ...info }, { throttleKey: 'churn_warning' })
      },
    )
    this.persistSessionEntry(entry)
  }
}
