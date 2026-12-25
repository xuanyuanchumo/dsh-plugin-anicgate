/** v1.36：工作空间管理器策略收口（从 workspace/manager.ts 拆分）：自动拉取建议/评估与模式判定。 */
import type { AutoPullMode, WorkspaceProfile, WorkspaceResult } from '../contracts.js'
import type { Config } from '../config.js'
import { cmpStr } from '../util/text.js'
import { WorkspaceUsageTracker } from './usage.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { effectivePinnedLimit } from '../shared/limits.js'
import { WorkspaceManagerView } from './manager-view.js'

export {
  type WorkspaceManagerOptions,
  type ResolvedWorkspace,
  type ResolveOptions,
} from './manager-base.js'

export class WorkspaceManager extends WorkspaceManagerView {
  async actWorkspaceSuggestion(
    index: string,
    toolName: string,
    action: 'accept' | 'dismiss',
    opts: { ifMatch: number },
  ): Promise<WorkspaceResult> {
    return this.runExclusive(async () => {
      await this.init()
      this.syncHostFacts()
      if (action !== 'accept' && action !== 'dismiss') return { ok: false, code: 'GW-E-610' }
      if (typeof toolName !== 'string' || !TOOL_NAME_RE.test(toolName))
        return { ok: false, code: 'GW-E-610' }
      const cfg = this.opts.getConfig()
      const now = this.opts.now()
      const entry = this.entryByIndex(index)
      if (!entry) return { ok: false, code: 'GW-E-612' }
      const prof = this.profileByKey(entry.key)
      if (!prof) return { ok: false, code: 'GW-E-612' }
      if (opts.ifMatch !== prof.revision)
        return { ok: false, code: 'GW-E-609', currentRevision: prof.revision }
      if (!prof.suggestions.some((s) => s.tool === toolName)) return { ok: false, code: 'GW-E-610' }
      if (
        action === 'accept' &&
        prof.pinned.length >=
          effectivePinnedLimit(cfg.workspace.maxPinnedTools, this.opts.getPool().names.length) &&
        !prof.pinned.some((p) => p.tool === toolName)
      ) {
        return { ok: false, code: 'GW-E-309' }
      }
      const next =
        action === 'accept'
          ? (() => {
              const t = WorkspaceUsageTracker.withAcceptedSuggestion(prof, toolName, now)
              return {
                ...t,
                suppressed: t.suppressed.filter((s) => s.tool !== toolName),
                updatedAt: now,
              }
            })()
          : WorkspaceUsageTracker.withDismissSuggestion(
              prof,
              toolName,
              now,
              cfg.workspace.autoPull.cooldownDays,
            )
      const nextProfiles = this.store.profiles.map((p) => (p.key === entry.key ? next : p))
      const saved = await this.commitProfiles(nextProfiles, now)
      if (!saved.ok) return { ok: false, code: saved.code }
      this.opts.audit({
        kind:
          action === 'accept' ? 'auto_pull_suggestion_adopted' : 'auto_pull_suggestion_dismissed',
        actor: 'user',
        tool: toolName,
        workspace: index,
        detail: { revision: next.revision },
      })
      this.opts.onCommitted?.({
        key: entry.key,
        index: entry.index,
        profile: next,
        prev: prof,
        tighten: false,
      })
      const detail = this.getWorkspace(this.entryByKey(entry.key)?.index ?? index)
      return { ok: true, ...(detail ? { detail } : {}) }
    })
  }

  /**
   * 会话结束后的自动拉取评估（A15）：v1.9 先执行闲置自动常驻降级（idleDemoteDays，仅 source='auto'），
   * 再按模式写入 suggestions 或 auto 提升一个（受 maxPerWeek 与 maxPinnedTools 限制）。
   */
  async evaluateAutoPull(
    keyString: string,
    _sessionId?: string,
  ): Promise<{
    suggestions: number
    promoted: string | null
    demoted: string[]
    refreshed?: number
    pruned?: number
  }> {
    return this.runExclusive(async () => {
      await this.init()
      const prof = this.profileByKey(keyString)
      let entry = this.entryByKey(keyString)
      if (!prof || !entry) return { suggestions: 0, promoted: null, demoted: [] }
      const cfg = this.opts.getConfig()
      const pool = this.opts.getPool()
      const now = this.opts.now()
      let current = prof
      let demoted: string[] = []
      // 闲置降级：仅自动晋升的常驻项；用户手动/采纳项永不自动移除
      const idle = this.usage.idleAutoDemote(prof, cfg, now)
      if (idle.length > 0) {
        const nextDemoted = WorkspaceUsageTracker.withIdleDemoted(prof, idle, now)
        if (nextDemoted !== prof) {
          const saved = await this.commitProfiles(
            this.store.profiles.map((p) => (p.key === keyString ? nextDemoted : p)),
            now,
          )
          if (saved.ok) {
            current = nextDemoted
            demoted = idle
            entry = this.entryByKey(keyString) ?? entry
            this.opts.audit({
              kind: 'auto_pull_demoted',
              actor: 'policy',
              workspace: entry.index,
              detail: { count: idle.length, tools: idle.join(',').slice(0, 60) },
            })
            this.opts.onCommitted?.({
              key: keyString,
              index: entry.index,
              profile: nextDemoted,
              prev: prof,
              tighten: false,
            })
          }
        }
      }
      const view = this.viewFor(entry, current)
      const outcome = this.usage.evaluate(view, current, pool, cfg, now)
      const refreshed = outcome.refreshed ?? []
      const pruned = outcome.pruned ?? []
      let suggestionsSaved = 0
      let refreshedSaved = 0
      let prunedSaved = 0
      let suggestionCommitOk = true
      const nextWithSugs = WorkspaceUsageTracker.withSuggestionChanges(
        current,
        outcome.suggestions,
        refreshed,
        pruned,
        now,
      )
      if (nextWithSugs !== current) {
        // v1.10：建议新增/刷新/剔除合并为一次原子提交；失败不修改内存 current，避免后续提升携带脏数据
        const saved = await this.commitProfiles(
          this.store.profiles.map((p) => (p.key === keyString ? nextWithSugs : p)),
          now,
        )
        if (saved.ok) {
          current = nextWithSugs
          suggestionsSaved = outcome.suggestions.length
          refreshedSaved = refreshed.length
          prunedSaved = pruned.length
          for (const s of outcome.suggestions) {
            this.opts.audit({
              kind: 'auto_pull_suggested',
              actor: 'policy',
              tool: s.tool,
              workspace: entry.index,
              detail: { calls: s.calls, sessions: s.sessions },
            })
          }
          if (refreshedSaved > 0) {
            this.opts.audit({
              kind: 'auto_pull_suggestions_refreshed',
              actor: 'policy',
              workspace: entry.index,
              detail: { count: refreshedSaved },
            })
          }
          if (prunedSaved > 0) {
            this.opts.audit({
              kind: 'auto_pull_suggestions_pruned',
              actor: 'policy',
              workspace: entry.index,
              detail: { count: prunedSaved, tools: pruned.join(',').slice(0, 60) },
            })
          }
        } else {
          // v1.11：建议生命周期提交失败时不得继续晋升（否则会把未刷新的旧建议随晋升一并写回）
          suggestionCommitOk = false
        }
      }
      const meta = {
        ...(refreshedSaved > 0 ? { refreshed: refreshedSaved } : {}),
        ...(prunedSaved > 0 ? { pruned: prunedSaved } : {}),
      }
      if (outcome.promote && suggestionCommitOk) {
        const tool = outcome.promote
        if (
          current.pinned.length <
            effectivePinnedLimit(cfg.workspace.maxPinnedTools, pool.names.length) &&
          !current.pinned.some((p) => p.tool === tool)
        ) {
          const next: WorkspaceProfile = {
            ...current,
            pinned: [...current.pinned, { tool, source: 'auto', since: now }],
            suggestions: current.suggestions.filter((s) => s.tool !== tool),
            revision: current.revision + 1,
            updatedAt: now,
          }
          const saved = await this.commitProfiles(
            this.store.profiles.map((p) => (p.key === keyString ? next : p)),
            now,
          )
          if (saved.ok) {
            this.usage.recordPromotion(next, tool, now)
            this.opts.audit({
              kind: 'auto_pull_promoted',
              actor: 'policy',
              tool,
              workspace: entry.index,
              detail: { revision: next.revision },
            })
            this.opts.onCommitted?.({
              key: keyString,
              index: entry.index,
              profile: next,
              prev: current,
              tighten: false,
            })
            const retention = cfg.workspace.autoPull.windowDays + 2
            await this.usage.flush(now, retention)
            return { suggestions: suggestionsSaved, promoted: tool, demoted, ...meta }
          }
        }
      }
      await this.usage.flush(now, cfg.workspace.autoPull.windowDays + 2)
      return { suggestions: suggestionsSaved, promoted: null, demoted, ...meta }
    })
  }

  /** 当前状态下某工具的自动拉取资格（面板/explain 用）。 */
  autoPullModeOf(prof: WorkspaceProfile | null, cfg: Config): AutoPullMode {
    return prof?.autoPull.mode ?? cfg.workspace.autoPull.mode
  }
}

export { cmpStr }
