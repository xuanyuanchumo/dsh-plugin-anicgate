/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：可见性应用、工作区事实同步与手动/工作区动作。 */
import type {
  GatewayToolSearchItem,
  HostWorkspaceSyncInfo,
  ManualResult,
  ToolExplain,
  WorkspaceDetail,
  WorkspacePatch,
  WorkspaceResolved,
  WorkspaceResult,
  WorkspaceSummary,
} from '../contracts.js'
import { isOpenAdmission } from '../config.js'
import { fingerprint as computeFingerprint } from '../cache/fingerprint.js'
import { buildDenyList } from '../host/adapter.js'
import type { ToolRecord } from '../model/types.js'
import { resolveBase } from '../policy/base.js'
import { canPromoteFeedbackNow, markFeedbackActivated } from './feedback-promote.js'
import { buildResyncedDecision } from './policy-views.js'
import { listDiscoverItems, searchDiscoverItems } from './discover.js'
import { buildToolExplain } from './explain.js'
import { type SessionEntry } from '../session/session.js'
import { effectiveSessionDeniedLimit } from '../shared/limits.js'
import { cmpStr } from '../util/text.js'
import type { WorkspaceView } from '../workspace/types.js'
import { type AgentLike, NON_DENIABLE } from './core-helpers.js'
import { GatewayCoreVisible } from './core-visible.js'

export abstract class GatewayCorePolicy extends GatewayCoreVisible {
  protected applyVisibility(
    entry: SessionEntry,
    agent: AgentLike,
    view: WorkspaceView | null,
  ): boolean {
    const rt = entry.runtime
    if (rt.ptcBypass) {
      this.disposeAdapter(rt)
      rt.adapterMode = null
      entry.state.adapterMode = null
      return true
    }
    if (!this.cfg.enabled || this.effectiveMode() === 'observe-only') {
      this.disposeAdapter(rt)
      rt.adapterMode = 'observe-only'
      entry.state.adapterMode = 'observe-only'
      return true
    }
    if (!this.capabilities.restrict) {
      rt.adapterMode = 'observe-only'
      entry.state.adapterMode = 'observe-only'
      this.enterDegraded('HOST_CAPABILITY_MISSING', 'restrict-unavailable')
      return false
    }
    const { visible, allNames } = this.computeVisible(entry, view)
    const denyKey = this.denyKeyOf(visible, allNames)
    if (
      rt.restrictionActive &&
      rt.adapterMode === 'scope-restrict' &&
      rt.appliedDenyKey === denyKey &&
      (denyKey === '' || rt.adapterDisposer !== null)
    ) {
      // v1.21：deny 集未变（例如宿主/池因 restrict 反馈产生可见性抖动）时不重复调用宿主 restrict，
      // 避免再次触发 tools/change 形成回环；只刷新只读快照与全集键。
      this.refreshHostExemptNames(entry, agent, visible, allNames)
      rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames)
      if (rt.verifyPending === null && allNames.length > 0) {
        const hidden = buildDenyList(visible, allNames)
        rt.verifyPending =
          hidden.length > 0 ? { expected: [...visible].sort(), hidden: [...hidden].sort() } : null
      }
      return true
    }
    // DSH tools.restrict 语义为「约束交集」；先应用新约束再释放旧约束，保持切换期间无可见性宽放间隙。
    const res = this.adapter.applyRestriction(agent.ctx?.tools, visible, allNames)
    if (res.ok) {
      this.disposeAdapter(rt)
      this.refreshHostExemptNames(entry, agent, visible, allNames)
      for (const n of allNames) rt.seenHostNames.add(n)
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
      if (res.dispose !== null) this.metrics.inc('restrict_applied_total')
      return true
    }
    this.disposeAdapter(rt)
    rt.adapterMode = 'observe-only'
    entry.state.adapterMode = 'observe-only'
    this.enterDegraded('RESTRICT_FAILED', res.reason ?? 'restrict-failed')
    return false
  }

  protected readWorkspaceFact(agent: AgentLike): {
    raw: string | null
    source: 'workingDirectory' | 'sessionHeader' | 'none'
    hostId?: string
  } {
    try {
      const session = agent.session
      const svc = (agent.ctx?.get?.('workingDirectory', false) ?? undefined) as
        | { get?: (s: unknown) => unknown; host?: (s: unknown) => unknown }
        | undefined
      if (svc && session) {
        let hostId: string | undefined
        let remoteCwd: string | null = null
        let hostSelected = false
        // v1.10（KB working-directory）：host(session) 返回 { id, cwd }，远程主机时项目发现应以 host.cwd 为准
        try {
          const host = typeof svc.host === 'function' ? svc.host(session) : undefined
          if (typeof host === 'string' && host.length > 0) hostId = host
          else if (host && typeof host === 'object') {
            hostSelected = true
            const h = host as { id?: unknown; cwd?: unknown }
            if (typeof h.id === 'string' && h.id.length > 0) hostId = h.id
            if (typeof h.cwd === 'string' && h.cwd.length > 0) remoteCwd = h.cwd
          }
        } catch {
          // host 读取失败按本地处理
        }
        let raw: string | null = remoteCwd
        // v1.11：host() 已选中远程宿主但缺少 cwd 时，不得回退到本地 svc.get 路径，避免把本地目录错绑到远程 hostId
        if (raw === null && !hostSelected && typeof svc.get === 'function') {
          const got = svc.get(session)
          if (typeof got === 'string') raw = got
          else if (got && typeof got === 'object') {
            const g = got as Record<string, unknown>
            if (typeof g.path === 'string') raw = g.path
            else if (typeof g.cwd === 'string') raw = g.cwd
            else if (typeof g.uri === 'string') raw = g.uri
            else if (typeof g.href === 'string') raw = g.href
          }
        }
        if (raw) {
          return { raw, source: 'workingDirectory', ...(hostId ? { hostId } : {}) }
        }
        if (hostSelected) return { raw: null, source: 'none' }
      }
    } catch {
      this.metrics.inc('workspace_resolve_failed_total')
    }
    const cwd = agent.session?.header?.cwd
    if (typeof cwd === 'string' && cwd.length > 0) return { raw: cwd, source: 'sessionHeader' }
    return { raw: null, source: 'none' }
  }

  protected onWorkspaceCommitted(evt: {
    key: string
    index: string | null
    profile: unknown
    tighten: boolean
  }): void {
    for (const entry of this.sessions.list()) {
      const bound = entry.state.workspaceKey === evt.key || entry.runtime.boundKey === evt.key
      if (!bound) continue
      if (evt.tighten) {
        entry.runtime.pendingReconcile = true
        this.metrics.inc('workspace_reconcile_marked_total')
      }
      if (this.cfg.workspace.applyMode === 'immediate' && !evt.tighten) {
        entry.runtime.snapshotFrozen = false
      }
    }
  }

  // —— 手动控制 ——

  protected entryOrError(agentId: string | undefined): {
    entry?: SessionEntry
    error?: ManualResult
  } {
    if (!agentId) return { error: { ok: false, code: 'GW-E-504' } }
    const entry = this.sessions.get(agentId)
    if (!entry) return { error: { ok: false, code: 'GW-E-504' } }
    return { entry }
  }

  unlock(agentId: string | undefined, toolName: string): ManualResult {
    const { entry, error } = this.entryOrError(agentId)
    if (!entry) return error!
    const pool = this.pool.current()
    const rec = pool.byName.get(toolName)
    if (!rec || !rec.registered) return { ok: false, code: 'GW-E-305' }
    if (rec.availability !== null && !rec.availability.available)
      return { ok: false, code: 'GW-E-302' }
    const view = this.views.get(entry.agentId) ?? null
    const custom = view !== null && view.mode === 'custom'
    if (custom && view && view.denied.has(toolName)) return { ok: false, code: 'GW-E-307' }
    if (entry.state.denied.has(toolName)) return { ok: false, code: 'GW-E-303' }
    if (custom && view && !view.allowed.has(toolName)) return { ok: false, code: 'GW-E-308' }
    if (entry.state.activeSet.has(toolName)) {
      if (isOpenAdmission(this.cfg)) {
        entry.state.manualActivated?.add(toolName)
        entry.state.deactivated?.delete(toolName)
      }
      return { ok: true, activeSetSize: entry.state.activeSet.size }
    }
    if (!isOpenAdmission(this.cfg)) {
      if (entry.state.activeSet.size >= this.cfg.maxActiveTools)
        return { ok: false, code: 'GW-E-401' }
      const tokens =
        [...entry.state.activeSet].reduce((s, n) => s + (pool.byName.get(n)?.tokens ?? 0), 0) +
        (rec.tokens ?? 0)
      if (tokens > this.cfg.maxActiveTokens) return { ok: false, code: 'GW-E-402' }
    }
    entry.state.activeSet.add(toolName)
    entry.state.suspended.delete(toolName)
    entry.state.deactivated?.delete(toolName)
    entry.state.manualActivated?.add(toolName)
    entry.state.feedbackActivated?.delete(toolName)
    entry.state.feedbackQueue = entry.state.feedbackQueue.filter((n) => n !== toolName)
    this.reapplyAfterManual(entry)
    this.auditLog.push({
      kind: 'manual_unlock',
      actor: 'user',
      tool: toolName,
      workspace: view?.index ?? undefined,
    })
    return { ok: true, activeSetSize: entry.state.activeSet.size }
  }

  deny(agentId: string | undefined, toolName: string): ManualResult {
    const { entry, error } = this.entryOrError(agentId)
    if (!entry) return error!
    const rec = this.pool.current().byName.get(toolName)
    if (!rec || !rec.registered) return { ok: false, code: 'GW-E-305' }
    if (rec.availability !== null && !rec.availability.available)
      return { ok: false, code: 'GW-E-302' }
    // v1.25：会话手动禁用上限随工具池规模动态扩容（effectiveSessionDeniedLimit），不再固定 64 截断。
    const denyLimit = effectiveSessionDeniedLimit(this.pool.current().names.length)
    if (!entry.state.denied.has(toolName) && entry.state.denied.size >= denyLimit)
      return { ok: false, code: 'GW-E-306' }
    entry.state.denied.add(toolName)
    entry.state.activeSet.delete(toolName)
    entry.state.suspended.delete(toolName)
    entry.state.feedbackQueue = entry.state.feedbackQueue.filter((n) => n !== toolName)
    entry.state.feedbackActivated?.delete(toolName)
    this.reapplyAfterManual(entry)
    this.auditLog.push({ kind: 'manual_deny', actor: 'user', tool: toolName })
    return { ok: true, activeSetSize: entry.state.activeSet.size }
  }

  undeny(agentId: string | undefined, toolName: string): ManualResult {
    const { entry, error } = this.entryOrError(agentId)
    if (!entry) return error!
    if (!entry.state.denied.has(toolName)) {
      const view = this.views.get(entry.agentId) ?? null
      if (view !== null && view.mode === 'custom' && view.denied.has(toolName)) {
        return { ok: false, code: 'GW-E-307', activeSetSize: entry.state.activeSet.size }
      }
      // 未手动禁用的解除请求为幂等空操作，不写审计
      return { ok: true, activeSetSize: entry.state.activeSet.size }
    }
    entry.state.denied.delete(toolName)
    entry.state.needBaseResolve = true
    this.reapplyAfterManual(entry)
    this.auditLog.push({ kind: 'manual_undeny', actor: 'user', tool: toolName })
    return { ok: true, activeSetSize: entry.state.activeSet.size }
  }

  /**
   * v1.41：首次隐藏调用反馈后立即放行该工具。
   * 首调仍由 guard 返回 NOT_ACTIVE；满足自动解锁条件的工具在此立即写入 activeSet/feedbackActivated
   * 并同步 restrict 与持久化，使同一步并行调用及后续步骤直接放行，不再依赖下一次 pre-step 才释放。
   */
  protected promoteFeedbackToolNow(entry: SessionEntry, toolName: string): boolean {
    if (this.disposed || !this.cfg.enabled) return false
    const state = entry.state
    const pool = this.pool.current()
    const view = this.views.get(entry.agentId) ?? null
    const input = {
      cfg: this.cfg,
      pool,
      state,
      toolName,
      view,
      inUniverse: this.isInSessionUniverse(entry, toolName),
    }
    if (!canPromoteFeedbackNow(input)) return false
    markFeedbackActivated(state, toolName)
    const agent = this.agentRefs.get(entry.agentId)
    if (agent) {
      const applied = this.applyVisibility(entry, agent, view)
      if (applied) {
        const finalNames = pool.names.filter((n) => state.activeSet.has(n))
        state.appliedNames = finalNames
        state.appliedFingerprint = computeFingerprint(pool, [...finalNames].sort(cmpStr))
      }
    }
    this.auditLog.push({
      kind: 'feedback_unlock',
      actor: 'policy',
      tool: toolName,
      workspace: view?.index ?? undefined,
      detail: { mode: 'immediate' },
    })
    this.metrics.inc('feedback_immediate_unlock_total')
    this.persistSessionEntry(entry)
    return true
  }

  protected reapplyAfterManual(entry: SessionEntry): void {
    const agent = this.agentRefs.get(entry.agentId)
    const view = this.views.get(entry.agentId) ?? null
    const pool = this.pool.current()
    const finalNames = pool.names.filter((n) => entry.state.activeSet.has(n))
    const fp = computeFingerprint(pool, [...finalNames].sort(cmpStr))
    let applied = false
    if (agent) applied = this.applyVisibility(entry, agent, view)
    // v1.8：手工操作成功施加后同步 applied*，避免下一步重复 apply 或多记一次 active_set_changed
    if (applied) {
      entry.state.appliedNames = finalNames
      entry.state.appliedFingerprint = fp
    }
    this.lastDecisions.set(entry.agentId, buildResyncedDecision(entry.state, fp))
    this.persistSessionEntry(entry)
  }

  evaluate(agentId: string): ManualResult {
    if (this.disposed) return { ok: false, code: 'GW-E-504' }
    const entry = this.sessions.get(agentId)
    if (!entry) return { ok: false, code: 'GW-E-504' }
    const agent = this.agentRefs.get(agentId)
    if (!agent) return { ok: false, code: 'GW-E-504' }
    void this.onPreStep(agent, { stepKey: null, messages: [] }).catch(() => {
      this.metrics.inc('pre_step_error_total')
    })
    return { ok: true, activeSetSize: entry.state.activeSet.size }
  }

  // —— 查询 ——

  explain(agentId: string, toolName: string): ToolExplain | null {
    const entry = this.sessions.get(agentId)
    if (!entry) return null
    const pool = this.pool.current()
    const view = this.views.get(agentId) ?? null
    const state = entry.state
    const decision = this.lastDecisions.get(agentId)
    const baseIncluded = resolveBase(pool, this.cfg, {
      universe: this.sessionUniverseFor(entry),
      promoted: [...state.promotedTools],
      excluded: state.deactivated,
      presetTools: this.presetToolsetFor(entry),
    }).baseSet.includes(toolName)
    return buildToolExplain({
      cfg: this.cfg,
      pool,
      state,
      view,
      decision,
      toolName,
      baseIncluded,
    })
  }

  resolveWorkspace(agentId: string): WorkspaceResolved | null {
    const entry = this.sessions.get(agentId)
    if (!entry) return null
    const rt = entry.runtime
    if (rt.boundSource === 'none' && !rt.boundIndex) return null
    const profile = rt.boundKey
      ? (this.workspace.storeState().profiles.find((p) => p.key === rt.boundKey) ?? null)
      : null
    const res: WorkspaceResolved = {
      index: rt.boundIndex ?? '',
      mode: profile?.mode ?? 'inherit',
      source: rt.boundSource,
    }
    const entryIdx = rt.boundIndex
    if (entryIdx) {
      const e = this.workspace.storeState().index.get(entryIdx)
      if (e?.hostId) res.hostId = e.hostId
    }
    return res
  }

  listWorkspaces(): WorkspaceSummary[] {
    return this.workspace.listWorkspaces()
  }

  /** v1.17：宿主工作区同步能力与数量。 */
  hostWorkspaceStatus(): HostWorkspaceSyncInfo {
    return this.workspace.hostStatus()
  }

  getWorkspace(index: string): WorkspaceDetail | null {
    return this.workspace.getWorkspace(index)
  }

  async putWorkspace(
    index: string,
    patch: WorkspacePatch,
    opts: { ifMatch: number },
  ): Promise<WorkspaceResult> {
    await this.init()
    const res = await this.workspace.putWorkspace(index, patch, opts)
    // v1.13：保留 session 有效视图到下一步重算（收紧即时、放宽下个会话），避免管理写操作后出现权限空窗
    return res
  }

  async deleteWorkspace(index: string, opts: { ifMatch: number }): Promise<WorkspaceResult> {
    await this.init()
    const res = await this.workspace.deleteWorkspace(index, opts)
    return res
  }

  async actWorkspaceSuggestion(
    index: string,
    toolName: string,
    action: 'accept' | 'dismiss',
    opts: { ifMatch: number },
  ): Promise<WorkspaceResult> {
    await this.init()
    const res = await this.workspace.actWorkspaceSuggestion(index, toolName, action, opts)
    return res
  }

  /** 保存前预览（纯计算，不落盘）。 */
  previewWorkspace(
    index: string,
    patch: unknown,
  ): { ok: boolean; message?: string; preview?: import('../contracts.js').WorkspacePreview } {
    return this.workspace.previewWorkspace(index, patch)
  }

  // —— v1.20：按需发现/激活入口（gateway_tools） ——

  /** v1.20：会话级可发现性过滤——已用户/工作空间禁止或范围外的工具不出现在发现结果中，避免诱导无效激活。 */
  protected isDiscoverableInSession(
    rec: ToolRecord,
    entry: SessionEntry | undefined,
    view: WorkspaceView | null,
  ): boolean {
    if (!entry) return true
    if (entry.state.denied.has(rec.name)) return false
    if (
      view &&
      view.mode === 'custom' &&
      (view.denied.has(rec.name) || !view.allowed.has(rec.name))
    )
      return false
    // v1.23：PTC 直通会话的发现结果仅限宿主当前真实可见工具，避免暴露程序绑定池。
    if (entry.runtime.ptcBypass) return entry.state.activeSet.has(rec.name)
    if (!this.isInSessionUniverse(entry, rec.name)) return false
    return true
  }

  /** v1.30：工具搜索（打分排序委托 discover 纯函数域；核心提供会话可见集与可发现性过滤）。 */
  protected searchGatewayTools(
    entry: SessionEntry | undefined,
    query: string,
    limit: number,
  ): { items: GatewayToolSearchItem[]; matched: number } {
    const pool = this.pool.current()
    const view = entry ? (this.views.get(entry.agentId) ?? null) : null
    const visible = entry ? this.visibleSetOf(entry.state, view, pool) : new Set<string>()
    return searchDiscoverItems({
      cfg: this.cfg,
      pool,
      visible,
      query,
      limit,
      isDiscoverable: (rec) => this.isDiscoverableInSession(rec, entry, view),
    })
  }

  /** v1.30：工具列表（无关键词；按插件/名称稳定排序，委托 discover 纯函数域）。 */
  protected listGatewayTools(
    entry: SessionEntry | undefined,
    limit: number,
  ): { items: GatewayToolSearchItem[]; total: number } {
    const pool = this.pool.current()
    const view = entry ? (this.views.get(entry.agentId) ?? null) : null
    const visible = entry ? this.visibleSetOf(entry.state, view, pool) : new Set<string>()
    return listDiscoverItems({
      cfg: this.cfg,
      pool,
      visible,
      limit,
      isDiscoverable: (rec) => this.isDiscoverableInSession(rec, entry, view),
    })
  }
}
