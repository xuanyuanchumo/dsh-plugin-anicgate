/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：可见集/隐藏判定、调用频率与宿主校验。 */
import type { BlockCode } from '../contracts.js'
import { isOpenAdmission } from '../config.js'
import { HIDDEN_TOOL_ERROR_NAME, hiddenToolDenial } from '../host/adapter.js'
import type { PoolSnapshot, SessionState } from '../model/types.js'
import { computeHiddenCallVerdict } from './hidden-verdict.js'
import {
  addPassThroughScopeVisible,
  buildDenyKey,
  buildHostUniverseKey,
  computeVisibleSet,
  mergeVisibleNames,
  readHostVisibleNamesFromTools,
} from './visible-set.js'
import { isManualOnly, isProgressive } from '../pool/derive.js'
import { type SessionEntry } from '../session/session.js'
import { effectiveSessionCallCountLimit, effectiveSessionPromotedLimit } from '../shared/limits.js'
import { hashKey, sessionHash } from '../workspace/usage.js'
import type { WorkspaceView } from '../workspace/types.js'
import {
  type AgentLike,
  agentKeyOf,
  agentOfPayload,
  PROBE_BASE_MS,
  PROBE_MAX_MS,
  NON_DENIABLE,
} from './core-helpers.js'
import { GatewayCoreAgent } from './core-agent.js'

export abstract class GatewayCoreVisible extends GatewayCoreAgent {
  /** v1.41：隐藏调用首次反馈后立即放行（由 GatewayCorePolicy 实现，确保同一步后续调用不再 NOT_ACTIVE）。 */
  protected abstract promoteFeedbackToolNow(entry: SessionEntry, toolName: string): boolean

  /**
   * v1.42：插件级唯一全局 tools/pre-execute 回调。
   * 按 exec.agent 路由到真实会话，禁止把其他会话的判定/计数施加到当前调用；
   * 任何内部异常只计数并返回结构化 fail-open/fail-closed，绝不向宿主抛错。
   */
  protected async handleHostPreExecute(exec: unknown, next: unknown): Promise<unknown> {
    const forward = async (): Promise<unknown> =>
      typeof next === 'function' ? await (next as () => Promise<unknown>)() : { kind: 'allow' }
    if (this.disposed || !this.cfg.enabled) return forward()
    const e = (typeof exec === 'object' && exec !== null ? exec : {}) as {
      name?: unknown
      agent?: unknown
    }
    const name = typeof e.name === 'string' ? e.name : ''
    if (!name) return forward()
    const agent = agentOfPayload(e.agent)
    const entry = agent ? this.sessions.get(agentKeyOf(agent)) : undefined
    if (!entry) return forward()
    let denial: ReturnType<typeof hiddenToolDenial> | null = null
    try {
      const verdict = this.hiddenCallVerdict(entry.agentId, name)
      if (verdict.allow) this.visibleCall(entry.agentId, name)
      else denial = hiddenToolDenial(verdict)
    } catch (err) {
      this.metrics.inc('pre_execute_error_total')
      this.recordError('pre_execute', err)
      if (this.cfg.failMode === 'closed') {
        denial = {
          reason: 'Gateway pre-execute check failed.',
          info: { name: HIDDEN_TOOL_ERROR_NAME, code: 'INTERNAL_ERROR' },
        }
      }
    }
    if (denial) return { kind: 'deny', ...denial }
    return forward()
  }

  protected hiddenCallVerdict(
    agentId: string,
    name: string,
  ): { allow: boolean; reason?: string; code?: BlockCode } {
    if (this.disposed) return { allow: true }
    if (!this.cfg.enabled) return { allow: true }
    const entry = this.sessions.get(agentId)
    if (!entry) return { allow: true }
    const state = entry.state
    const pool = this.pool.current()
    const view = this.views.get(agentId) ?? null
    const custom = view !== null && view.mode === 'custom'
    // v1.43：已激活工具直接放行，跳过宿主 visible 快照回读（pre-execute + guard 热路径零 getAll 开销）。
    if (!entry.runtime.ptcBypass && state.activeSet.has(name)) return { allow: true }
    // v1.24：在已施加 restrict 的会话中，guard 前刷新宿主实际可见但网关未纳入的工具，
    // 将其纳入 hostExemptNames/sessionUniverse，避免 cua_run_code 等 own/include 工具被误判作用域外。
    // v1.43：PTC 直通判定只使用 denied/工作空间视图，不需要宿主回读。
    if (entry.runtime.restrictionActive && !entry.runtime.ptcBypass) {
      const agent = this.agentRefs.get(agentId)
      if (agent)
        this.refreshHostExemptNames(entry, agent, this.visibleSetOf(state, view, pool), pool.names)
    }
    const verdict = computeHiddenCallVerdict({
      cfg: this.cfg,
      effectiveMode: this.effectiveMode(),
      pool,
      state,
      ptcBypass: entry.runtime.ptcBypass,
      hostExemptNames: entry.runtime.hostExemptNames,
      toolName: name,
      custom,
      viewDenied: view ? view.denied : null,
      viewAllowed: view ? view.allowed : null,
      inUniverse: this.isInSessionUniverse(entry, name),
    })
    if (verdict.allow) return { allow: true }
    const code = verdict.code ?? 'NOT_ACTIVE'
    const canRelease =
      verdict.enqueueable === true && (verdict.enqueue || verdict.alreadyQueued) === true
    if (verdict.enqueue) state.feedbackQueue.push(name)
    this.metrics.inc('hidden_calls_blocked_total', { code })
    this.auditLog.push({
      kind: 'hidden_call_blocked',
      actor: 'guard',
      tool: name,
      reasonCode: code,
      workspace: view?.index ?? undefined,
    })
    let released = false
    // v1.41：首次隐藏调用仍返回 NOT_ACTIVE；满足自动解锁条件时立即写入 activeSet/feedbackActivated
    // 并同步 restrict，后续同批/后续步调用直接命中 activeSet 放行，不再重复 NOT_ACTIVE。
    if (canRelease && this.promoteFeedbackToolNow(entry, name)) {
      released = true
      this.recordToolDemand(agentId, name)
    }
    if (verdict.bypass) {
      return {
        allow: false,
        code,
        reason: `工具「${name}」被用户或工作空间策略禁止（${code}）。`,
      }
    }
    const tail =
      verdict.enqueueable && (verdict.enqueue || verdict.alreadyQueued)
        ? released
          ? '已记录为解锁候选并立即放行，后续调用将成功；如为禁止项请调整工作空间策略。'
          : '已记录为解锁候选；如为禁止项请调整工作空间策略。'
        : '未加入自动解锁候选；如为禁止项请调整工作空间策略，或手动解锁。'
    return {
      allow: false,
      code,
      reason: `工具「${name}」当前不在本会话可见工具集中（${code}）。${tail}`,
    }
  }

  /** v1.41：统一记录工具需求（放行调用与隐藏反馈共用，按工作空间桶隔离统计）。 */
  protected recordToolDemand(agentId: string, name: string): void {
    const entry = this.sessions.get(agentId)
    const boundKey = entry?.runtime.boundKey
    if (!boundKey) return
    this.workspace.usage.recordUsage(hashKey(boundKey), sessionHash(agentId), name, this.now())
    this.usageCounter += 1
    if (this.usageCounter % 20 === 0) {
      const flushing = this.flushUsage()
      void this.track(flushing)
    }
  }

  protected visibleCall(agentId: string, name: string): void {
    const entry = this.sessions.get(agentId)
    if (!entry || !this.cfg.enabled) return
    if (name === 'gateway_status' || name === 'gateway_tools') return
    this.recordCallFrequency(entry, name)
    // 按工作空间桶统计（GW-FR-026）；会话只落不可逆哈希，避免跨空间污染自动拉取
    this.recordToolDemand(agentId, name)
    this.metrics.inc('tool_calls_total')
  }

  /**
   * v1.22：会话级工具调用频率计数与动态晋升。
   * - 计数表容量 128，按插入序淘汰最旧键；单工具计数封顶 1e6；
   * - 达 promoteAfterCalls 时，把作用域内、已注册、非 manual-only、非基础集常驻的工具加入
   *   `promotedTools` 并置 `needBaseResolve=true`，下一步 resolveBase 将其并入基础集（若配额未满）；
   * - 晋升后仍受用户/工作空间禁止、可用性与工作空间 scope 约束；只影响本会话，不写回配置。
   */

  protected recordCallFrequency(entry: SessionEntry, name: string): void {
    if (entry.runtime.ptcBypass) return
    // v1.24：开放准入没有容量压力，频率晋升常驻不再必要（仅 legacy-cap 保留）
    if (isOpenAdmission(this.cfg)) return
    if (!this.cfg.dynamicBaseEnabled || !isProgressive(this.cfg)) return
    const pool = this.pool.current()
    if (pool.internalNames.includes(name)) return
    const rec = pool.byName.get(name)
    if (!rec || !rec.registered) return
    if (entry.runtime.hostExemptNames.has(name)) return
    if (entry.state.denied.has(name) || isManualOnly(rec, this.cfg)) return
    if (!this.isInSessionUniverse(entry, name)) return
    const counts = entry.runtime.callCounts
    const prev = counts.get(name) ?? 0
    if (prev === 0 && counts.size >= effectiveSessionCallCountLimit(pool.names.length)) {
      const oldest = counts.keys().next().value as string | undefined
      if (oldest !== undefined) counts.delete(oldest)
    }
    const next = Math.min(1_000_000, prev + 1)
    counts.set(name, next)
    if (next < this.cfg.promoteAfterCalls) return
    const promoted = entry.state.promotedTools
    if (promoted.has(name) || entry.state.baseSet.includes(name)) return
    if (promoted.size >= effectiveSessionPromotedLimit(pool.names.length)) {
      this.metrics.inc('dynamic_base_promoted_capped_total')
      return
    }
    promoted.add(name)
    entry.state.needBaseResolve = true
    this.metrics.inc('dynamic_base_promoted_total')
    this.auditLog.push({
      kind: 'dynamic_promote',
      actor: 'policy',
      tool: name,
      workspace: entry.runtime.boundIndex ?? undefined,
      detail: { calls: next, threshold: this.cfg.promoteAfterCalls },
    })
  }

  protected visibleSetOf(
    state: SessionState,
    view: WorkspaceView | null,
    pool: PoolSnapshot,
  ): Set<string> {
    return computeVisibleSet(state, view, pool, this.cfg.unmanagedPolicy)
  }

  protected hostUniverseKey(
    agent?: AgentLike,
    exempt?: ReadonlySet<string>,
    extraSeen?: ReadonlySet<string>,
  ): string {
    let sourceNames: string[] = []
    try {
      sourceNames = this.toolsSource?.().map((d) => d.name) ?? []
    } catch {
      // 宿主工具枚举失败时退回池快照
    }
    const scopeNames = agent ? (this.readHostVisibleNames(agent) ?? []) : []
    return buildHostUniverseKey({
      pool: this.pool.current(),
      sourceNames,
      scopeNames,
      extraSeen,
      exempt,
    })
  }

  protected denyKeyOf(visible: ReadonlySet<string>, allNames: readonly string[]): string {
    return buildDenyKey(visible, allNames)
  }

  protected computeVisible(
    entry: SessionEntry,
    view: WorkspaceView | null,
  ): { visible: Set<string>; allNames: string[] } {
    const pool = this.pool.current()
    const visible = this.visibleSetOf(entry.state, view, pool)
    let sourceNames: string[] = []
    try {
      sourceNames = this.toolsSource?.().map((d) => d.name) ?? []
    } catch {
      // 宿主工具枚举失败时退回池快照，保证 applyVisibility 不抛出
    }
    // v1.21：补入活跃 Agent 作用域工具（如预设或 CUA 动态注册、尚未进入池快照的 fetch/cua 工具）。
    // 否则 deny 名单缺项会让 progressive/deny 的隐藏集出现可见性泄漏；pass-through 需同步放行未纳管项。
    const agent = this.agentRefs.get(entry.agentId)
    const scopeNames = agent ? (this.readHostVisibleNames(agent) ?? []) : []
    if (entry.runtime.universeKnown && entry.runtime.presetScopeNames !== null) {
      for (const n of scopeNames) entry.runtime.presetScopeNames.add(n)
    }
    for (const n of scopeNames) entry.runtime.seenHostNames.add(n)
    const allNames = mergeVisibleNames(pool, sourceNames, scopeNames, entry.runtime.seenHostNames)
    for (const n of allNames) entry.runtime.seenHostNames.add(n)
    if (this.cfg.unmanagedPolicy === 'pass-through') {
      addPassThroughScopeVisible(visible, entry.state, view, pool, scopeNames)
    }
    return { visible, allNames }
  }

  protected readHostVisibleNames(agent: AgentLike): string[] | null {
    return readHostVisibleNamesFromTools(agent.ctx?.tools)
  }

  /** E-03：校验上一步 restrict 效果；不匹配先重试一次，再次不匹配进入降级并等待半开探测。 */
  protected verifyAppliedSet(agent: AgentLike, entry: SessionEntry): void {
    const rt = entry.runtime
    const pending = rt.verifyPending
    if (!pending) return
    rt.verifyPending = null
    if (
      this.adapterDegraded ||
      rt.adapterMode !== 'scope-restrict' ||
      this.effectiveMode() === 'observe-only'
    )
      return
    const hostNames = this.readHostVisibleNames(agent)
    if (!hostNames || hostNames.length === 0) return
    const hostSet = new Set(hostNames)
    const poolNames = this.pool.current().names
    // 若宿主 getAll() 返回全量池（而非当前上下文可见集），无法据此判定 mismatch，保守跳过
    const looksGlobal =
      pending.hidden.length > 0 && poolNames.length > 0 && poolNames.every((n) => hostSet.has(n))
    if (looksGlobal) return
    // v1.21：own/include 注册工具不受 restrict 约束，不计为泄漏；只在首次观测到的宿主快照内判定缺失
    const exempt = rt.hostExemptNames
    const observed = rt.observedHostNames
    const leaked = pending.hidden.filter((n) => hostSet.has(n) && !exempt.has(n))
    const missing = pending.expected.filter(
      (n) => !hostSet.has(n) && !exempt.has(n) && (observed === null || observed.has(n)),
    )
    if (leaked.length === 0 && missing.length === 0) {
      rt.mismatchRetries = 0
      return
    }
    if (leaked.length > 0 || missing.length > 0) {
      this.metrics.inc('apply_mismatch_total')
      this.auditLog.push({
        kind: 'apply_mismatch',
        actor: 'system',
        reasonCode: 'GW-E-204',
        detail: { leaked: leaked.length, missing: missing.length },
      })
      rt.mismatchRetries += 1
      this.disposeAdapter(rt)
      rt.adapterMode = 'observe-only'
      entry.state.adapterMode = 'observe-only'
      if (rt.mismatchRetries > 1) {
        this.enterDegraded('APPLY_MISMATCH', `leaked=${leaked.length},missing=${missing.length}`)
      } else {
        this.metrics.inc('apply_mismatch_retry_total')
      }
    }
  }

  protected degradeProbeFailed(entry: SessionEntry): void {
    entry.runtime.adapterMode = 'observe-only'
    entry.state.adapterMode = 'observe-only'
    entry.runtime.restrictionActive = false
    entry.runtime.verifyPending = null
    this.probeAttempt += 1
    this.nextProbeAt =
      this.now() + Math.min(PROBE_MAX_MS, PROBE_BASE_MS * 2 ** Math.min(this.probeAttempt, 4))
    this.metrics.inc('probe_total', { result: 'fail' })
  }

  /** 半开探测：退避到期后重试 restrict；成功恢复并让其他会话下一步重施约束。 */
  protected tryProbeDegraded(
    agent: AgentLike,
    entry: SessionEntry,
    view: WorkspaceView | null,
  ): boolean {
    if (!this.capabilities.restrict) {
      this.degradeProbeFailed(entry)
      return false
    }
    const rt = entry.runtime
    const { visible, allNames } = this.computeVisible(entry, view)
    const denyKey = this.denyKeyOf(visible, allNames)
    if (
      rt.restrictionActive &&
      rt.adapterMode === 'scope-restrict' &&
      rt.appliedDenyKey === denyKey &&
      (denyKey === '' || rt.adapterDisposer !== null)
    ) {
      this.refreshHostExemptNames(entry, agent, visible, allNames)
      rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames)
      return true
    }
    const res = this.adapter.applyRestriction(agent.ctx?.tools, visible, allNames)
    if (!res.ok) {
      this.degradeProbeFailed(entry)
      return false
    }
    this.refreshHostExemptNames(entry, agent, visible, allNames)
    for (const n of allNames) rt.seenHostNames.add(n)
    const attempts = this.probeAttempt + 1
    this.disposeAdapter(rt)
    rt.adapterDisposer = res.dispose
    rt.adapterMode = res.mode
    rt.restrictionActive = true
    rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames)
    rt.appliedDenyKey = denyKey
    entry.state.adapterMode = res.mode
    const hidden = allNames.filter((n) => !visible.has(n) && !NON_DENIABLE.has(n))
    rt.verifyPending =
      hidden.length > 0 ? { expected: [...visible].sort(), hidden: [...hidden].sort() } : null
    rt.mismatchRetries = 0
    this.adapterDegraded = false
    this.degradedReason = undefined
    this.probeAttempt = 0
    this.nextProbeAt = 0
    this.metrics.inc('adapter_restored_total')
    this.metrics.inc('probe_total', { result: 'ok' })
    this.auditLog.push({
      kind: 'adapter_restored',
      actor: 'system',
      detail: { attempts },
    })
    for (const other of this.sessions.list()) {
      if (other === entry) continue
      other.runtime.restrictionActive = false
      other.runtime.verifyPending = null
    }
    return true
  }
}
