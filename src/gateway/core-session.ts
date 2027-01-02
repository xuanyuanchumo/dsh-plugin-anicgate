/**
 * v1.38：会话身份与最小工具集投影域（从 core-service 按领域拆分）。
 * 负责把宿主工作空间成员、网关运行时会话与工作空间策略合成为会话级摘要/详情；
 * 只读投影，不修改宿主工作空间或会话内容，不暴露原始 sessionId/路径/标题。
 */
import type {
  SessionRuntimeState,
  SessionRuntimeView,
  SessionToolsetDetail,
  SessionToolsetResult,
  WorkspaceSessionList,
  WorkspaceSessionSummary,
} from '../contracts.js'
import { sessionRefOf } from '../shared/session-ref.js'
import { WORKSPACE_SESSIONS_PAGE_DEFAULT, WORKSPACE_SESSIONS_PAGE_MAX } from '../shared/limits.js'
import type { SessionEntry } from '../session/session.js'
import { normalizeSessionToolsetPatch } from '../session/toolset-store.js'
import { solveInheritedToolset, solveSessionToolset } from '../session/toolset-solver.js'
import { composeWorkspaceView } from '../workspace/view.js'
import { deriveSessionUniverse } from './preset-scope.js'
import type {
  SessionMemberLocation,
  WorkspaceSessionMember,
  WorkspaceSessionsSnapshot,
} from '../workspace/types.js'
import { GatewayCoreService } from './core-service.js'

interface SessionContext {
  ref: string
  member: WorkspaceSessionMember | null
  location: SessionMemberLocation | null
  entry: SessionEntry | null
  workspaceIndex: string | null
  workspaceTitle?: string
  hostWorkspaceId?: string
  source: 'host' | 'observed' | 'runtime'
  presetId: string | null
  presetKnown: boolean
  presetTools: string[]
}

export abstract class GatewayCoreSession extends GatewayCoreService {
  protected runtimeStateOf(entry: SessionEntry): SessionRuntimeState {
    if (this.agentRefs.has(entry.agentId)) return 'live'
    return entry.runtime.restoredFromDisk ? 'restored' : 'snapshot'
  }

  protected runtimeEntriesByRef(): Map<string, SessionEntry> {
    const map = new Map<string, SessionEntry>()
    for (const entry of this.sessions.list()) {
      const ref = sessionRefOf(entry.agentId)
      if (ref && !map.has(ref)) map.set(ref, entry)
    }
    return map
  }

  /** 解析某 sessionRef 的上下文：宿主成员/观测归属 + 运行时会话 + 预设默认工具集。 */
  protected resolveSessionContext(
    ref: string,
    runtimeMap = this.runtimeEntriesByRef(),
  ): SessionContext | null {
    const entry = runtimeMap.get(ref) ?? null
    const location = this.workspace.locateSessionMember(ref)
    if (!entry && !location) return null
    const boundIndex = entry?.runtime.boundIndex ?? null
    const workspaceIndex = location?.index ?? boundIndex
    const entryMeta = workspaceIndex
      ? (this.workspace.storeState().index.get(workspaceIndex) ?? null)
      : null
    const workspaceTitle = location?.workspaceTitle ?? entryMeta?.displayName
    const hostWorkspaceId = location?.hostWorkspaceId ?? entryMeta?.hostWorkspace?.id
    const source: SessionContext['source'] = location?.source ?? (entry ? 'runtime' : 'observed')

    let presetId: string | null = location?.presetId ?? null
    let presetTools: string[] = []
    let presetKnown = false
    if (entry) {
      presetId = entry.runtime.presetId ?? presetId
      presetTools = this.presetToolsetFor(entry)
      presetKnown = presetId !== null
    } else if (presetId !== null && Array.isArray(this.hostPresetTools[presetId])) {
      presetTools = [...new Set(this.hostPresetTools[presetId]!)]
      presetKnown = true
    }
    return {
      ref,
      member: location
        ? {
            ref,
            source: location.source,
            ...(location.presetId ? { presetId: location.presetId } : {}),
            ...(location.createdAt ? { createdAt: location.createdAt } : {}),
          }
        : null,
      location,
      entry,
      workspaceIndex,
      ...(workspaceTitle ? { workspaceTitle } : {}),
      ...(hostWorkspaceId ? { hostWorkspaceId } : {}),
      source,
      presetId,
      presetKnown,
      presetTools,
    }
  }

  /**
   * 获取某会话的当前有效工作空间视图。
   * v1.38：以当前已提交的工作空间档案实时合成（denied/scope/pinned 始终是硬上界，
   * 不被运行期旧冻结视图滞后遮蔽；运行期实际应用仍由 pre-step 的收紧/对账流程完成）。
   */
  protected sessionViewFor(ctx: SessionContext) {
    const idx = ctx.workspaceIndex ?? ctx.entry?.runtime.boundIndex ?? null
    if (!idx) return null
    const state = this.workspace.storeState()
    const indexEntry = state.index.get(idx)
    if (!indexEntry) return null
    const profile = state.profiles.find((p) => p.key === indexEntry.key) ?? null
    return composeWorkspaceView(idx, profile, state.revision, this.pool.current(), this.cfg)
  }

  protected solveForContext(ctx: SessionContext) {
    const pool = this.pool.current()
    const view = this.sessionViewFor(ctx)
    const entry = ctx.entry
    // v1.41：未运行会话也按「预设官方工具集 ∪ 根作用域插件 ∪ 内部入口」投影会话可见域，
    // 使工作空间/会话抽屉能展示并自定义根级插件工具（如 timeline_pull/gitkb_check）。
    const universe = entry
      ? this.sessionUniverseFor(entry)
      : ctx.presetKnown || ctx.presetId
        ? deriveSessionUniverse(
            {
              presetId: ctx.presetId,
              universeKnown: true,
              presetScopeNames: null,
              hostExemptNames: new Set<string>(),
              ptcBypass: false,
            },
            this.presetSources(),
          )
        : null
    const baseActive = this.presetToolsetBaseActive()
    const inherited = solveInheritedToolset({
      presetId: ctx.presetId,
      presetKnown: ctx.presetKnown,
      presetTools: ctx.presetTools,
      universe,
      view,
      pool,
      cfg: this.cfg,
      baseActive,
    })
    const override = this.sessionOverrideOf(ctx.ref)
    const solution = solveSessionToolset({
      presetId: ctx.presetId,
      presetKnown: ctx.presetKnown,
      presetTools: ctx.presetTools,
      universe,
      view,
      pool,
      cfg: this.cfg,
      override,
      baseActive,
      inherited,
    })
    return { solution, override, view }
  }

  protected summaryOfContext(ctx: SessionContext, listedIndex: string): WorkspaceSessionSummary {
    const { solution, override } = this.solveForContext(ctx)
    const entry = ctx.entry
    const state: SessionRuntimeState = entry ? this.runtimeStateOf(entry) : 'unseen'
    const bound = entry?.runtime.boundIndex ?? undefined
    return {
      ref: ctx.ref,
      ...(ctx.presetId ? { presetId: ctx.presetId } : {}),
      ...(ctx.member?.createdAt ? { createdAt: ctx.member.createdAt } : {}),
      source: ctx.location?.source === 'host' ? 'host' : 'observed',
      ...(entry ? { runtimeIndex: entry.index } : {}),
      runtimeState: state,
      ...(entry?.runtime.ptcBypass ? { ptcBypass: true } : {}),
      workspaceIndex: listedIndex,
      ...(bound && bound !== listedIndex ? { boundWorkspaceIndex: bound } : {}),
      toolset: {
        mode: override.mode,
        revision: override.revision,
        inheritedCount: solution.inheritedCount,
        effectiveCount: solution.effectiveCount,
        addedCount: solution.effective.addedTools.length,
        removedCount: solution.effective.removedTools.length,
        conflictCount: solution.conflictCount,
      },
    }
  }

  /** v1.38：GET /workspaces/:idx/sessions（分页成员摘要，不暴露原始会话标识）。 */
  listWorkspaceSessions(
    index: string,
    opts: { offset?: number; limit?: number } = {},
  ): WorkspaceSessionList | null {
    const snapshot: WorkspaceSessionsSnapshot | null = this.workspace.workspaceSessionMembers(index)
    if (!snapshot) return null
    const total = snapshot.members.length
    const offset = Math.max(0, Math.min(1_000_000, Math.floor(opts.offset ?? 0)))
    const limit = Math.max(
      1,
      Math.min(
        WORKSPACE_SESSIONS_PAGE_MAX,
        Math.floor(opts.limit ?? WORKSPACE_SESSIONS_PAGE_DEFAULT),
      ),
    )
    const page = snapshot.members.slice(offset, offset + limit)
    const runtimeMap = this.runtimeEntriesByRef()
    const sessions: WorkspaceSessionSummary[] = []
    for (const member of page) {
      const ctx = this.resolveSessionContext(member.ref, runtimeMap)
      if (!ctx) continue
      sessions.push(this.summaryOfContext(ctx, index))
    }
    return {
      index,
      workspaceTitle: snapshot.workspaceTitle,
      total,
      offset,
      limit,
      observedCount: snapshot.observedCount,
      ...(snapshot.hostWorkspace
        ? {
            hostWorkspace: {
              id: snapshot.hostWorkspace.id,
              sessionCount: snapshot.hostWorkspace.sessionCount,
            },
          }
        : {}),
      sessions,
    }
  }

  /** v1.38：GET /session/:ref（当前会话继承默认最小工具集与运行态只读投影）。 */
  getSessionToolset(ref: string): SessionToolsetDetail | null {
    const ctx = this.resolveSessionContext(ref)
    if (!ctx) return null
    const { solution, override, view } = this.solveForContext(ctx)
    const entry = ctx.entry
    let runtime: SessionRuntimeView | null = null
    if (entry) {
      const state = this.runtimeStateOf(entry)
      const pool = this.pool.current()
      const visible = this.visibleSetOf(entry.state, view, pool)
      runtime = {
        index: entry.index,
        state,
        steps: entry.state.steps,
        baseCount: entry.state.baseSet.length,
        activeCount: entry.state.activeSet.size,
        visibleCount: visible.size,
        ...(entry.runtime.ptcBypass ? { ptcBypass: true } : {}),
      }
    }
    return {
      ref,
      workspaceIndex: ctx.workspaceIndex,
      ...(ctx.workspaceTitle ? { workspaceTitle: ctx.workspaceTitle } : {}),
      ...(ctx.hostWorkspaceId ? { hostWorkspaceId: ctx.hostWorkspaceId } : {}),
      source: ctx.source,
      ...(ctx.presetId ? { presetId: ctx.presetId } : {}),
      presetKnown: ctx.presetKnown,
      runtime,
      inherited: solution.inherited,
      override,
      effective: solution.effective,
      tools: solution.tools,
      revision: override.revision,
    }
  }

  /** v1.39：PUT /session/:ref/toolset —— 校验 If-Match、持久化 delta、审计并触发在途会话下一步重算。 */
  async putSessionToolset(
    ref: string,
    patch: { mode: 'inherit' | 'custom'; added?: readonly string[]; removed?: readonly string[] },
    opts: { ifMatch: number },
  ): Promise<SessionToolsetResult> {
    const ctx = this.resolveSessionContext(ref)
    if (!ctx) return { ok: false, code: 'GW-E-504' }
    const normalized = normalizeSessionToolsetPatch(patch)
    if (!normalized) return { ok: false, code: 'GW-E-614' }
    const before = this.sessionOverrideOf(ref)
    const res = await this.sessionToolsets.put(ref, normalized, opts.ifMatch, this.now())
    if (!res.ok) return res
    const nextAdded = new Set(normalized.added ?? [])
    const nextRemoved = new Set(normalized.removed ?? [])
    for (const entry of this.sessions.list()) {
      if (sessionRefOf(entry.agentId) !== ref) continue
      entry.state.needBaseResolve = true
      // 取消添加的工具立即退出 activeSet；恢复继承的移除项由下一步 needBaseResolve 重新并入 base。
      for (const tool of before.added) {
        if (!nextAdded.has(tool)) entry.state.activeSet.delete(tool)
      }
      for (const tool of nextRemoved) {
        // v1.43：显式移出最小常驻集时同步清理该工具的动态/手工激活与待解锁队列，避免旧队列回填。
        entry.state.activeSet.delete(tool)
        entry.state.feedbackActivated?.delete(tool)
        entry.state.manualActivated?.delete(tool)
      }
      if (nextRemoved.size > 0) {
        entry.state.feedbackQueue = entry.state.feedbackQueue.filter((n) => !nextRemoved.has(n))
      }
      // v1.44：保存即向宿主 restrict 同步收紧（不等下一步）；新增/恢复项仍由下一步 needBaseResolve 并入。
      this.reapplyAfterManual(entry)
    }
    this.auditLog.push({
      kind: 'session_toolset_changed',
      actor: 'user',
      workspace: ctx.workspaceIndex ?? undefined,
      detail: {
        mode: normalized.mode,
        added: normalized.added?.length ?? 0,
        removed: normalized.removed?.length ?? 0,
        revision: res.entry.revision,
      },
    })
    const detail = this.getSessionToolset(ref)
    return detail ? { ok: true, detail } : { ok: false, code: 'GW-E-504' }
  }
}
