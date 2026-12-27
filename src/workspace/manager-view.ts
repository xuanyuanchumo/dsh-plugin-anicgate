/** v1.36：工作空间管理器视图/变更层（从 workspace/manager.ts 拆分）：会话观察、列表/详情投影与提交/删除。 */
import type {
  WorkspaceDetail,
  WorkspacePreview,
  WorkspaceProfile,
  WorkspaceResult,
  WorkspaceSummary,
} from '../contracts.js'
import { persistWorkspaceStore } from './store.js'
import type { WorkspaceIndexEntry, WorkspaceKey, WorkspaceView } from './types.js'
import { hashKey } from './usage.js'
import {
  applyWorkspacePatch,
  composeWorkspaceView,
  isProfileTooLarge,
  isTightening,
  projectDetail,
  projectPreview,
  projectSummary,
  validatePatch,
} from './view.js'
import { WorkspaceManagerBase } from './manager-base.js'
import { sessionRefOf } from '../shared/session-ref.js'

export abstract class WorkspaceManagerView extends WorkspaceManagerBase {
  observe(keyObj: WorkspaceKey, sessionId?: string): void {
    const existing = this.observed.get(keyObj.key)
    if (existing) {
      // v1.9：已观察到的目录仅更新会话集合，不重建索引（每步 O(N) 降为 O(1)）
      if (sessionId) existing.sessions.add(sessionId)
      return
    }
    this.observed.set(keyObj.key, {
      keyObj,
      sessions: new Set<string>(sessionId ? [sessionId] : []),
    })
    // 已配置的 profile 早已在索引中（sessionCount 动态读取），无需重建
    if (this.profileByKey(keyObj.key) === null) this.rebuildIndex()
  }

  /**
   * v1.11：仅解绑指定工作空间观察项（用于目录切换），保留该会话在其他键上的观察关系。
   * v1.12：空观察项一律移除（已配置键由 profile 保证索引，不保留会制造“幽灵工作空间”）；
   * 仅在移除的是未配置键（索引条目随之消失）时重建索引。
   */
  releaseSessionAt(key: string, sessionId: string): boolean {
    const obs = this.observed.get(key)
    if (!obs || !obs.sessions.delete(sessionId)) return false
    if (obs.sessions.size === 0) {
      this.observed.delete(key)
      if (this.profileByKey(key) === null) this.rebuildIndex()
    }
    return true
  }

  releaseSession(sessionId: string): string[] {
    const released: string[] = []
    let indexChanged = false
    for (const [key, obs] of this.observed) {
      if (!obs.sessions.delete(sessionId)) continue
      released.push(key)
      if (obs.sessions.size === 0) {
        this.observed.delete(key)
        if (this.profileByKey(key) === null) indexChanged = true
      }
    }
    if (indexChanged) this.rebuildIndex()
    return released
  }

  protected entryByKey(key: string): WorkspaceIndexEntry | null {
    for (const entry of this.store.index.values()) if (entry.key === key) return entry
    return null
  }

  protected entryByIndex(index: string): WorkspaceIndexEntry | null {
    return this.store.index.get(index) ?? null
  }

  protected sessionCountOf(key: string): number {
    const obs = this.observed.get(key)
    const observedCount = obs?.sessions.size ?? 0
    const hostMeta = this.hostByKey.get(key)
    const hostDeclared = hostMeta?.sessionCount ?? 0
    // 旧宿主投影无成员明细：保持 v1.17 的 max(观测, 宿主计数) 口径。
    if (!hostMeta?.sessions) return Math.max(observedCount, hostDeclared)
    const hostRefs = new Set(hostMeta.sessions.map((s) => s.ref))
    let extraObserved = 0
    if (obs) {
      const seen = new Set<string>()
      for (const sessionId of obs.sessions) {
        const ref = sessionRefOf(sessionId)
        if (!ref || seen.has(ref)) continue
        seen.add(ref)
        if (!hostRefs.has(ref)) extraObserved += 1
      }
    }
    // 宿主声明数量优先（成员明细可能因上限截断），再补足未出现在宿主成员中的网关观测会话。
    return Math.max(hostDeclared, hostRefs.size) + extraObserved
  }

  protected viewFor(entry: WorkspaceIndexEntry, prof: WorkspaceProfile | null): WorkspaceView {
    return composeWorkspaceView(
      entry.index,
      prof,
      this.store.revision,
      this.opts.getPool(),
      this.opts.getConfig(),
    )
  }

  listWorkspaces(): WorkspaceSummary[] {
    this.syncHostFacts()
    const out: WorkspaceSummary[] = []
    for (const entry of this.store.index.values()) {
      const prof = this.profileByKey(entry.key)
      out.push(
        projectSummary(entry, prof, this.viewFor(entry, prof), this.sessionCountOf(entry.key)),
      )
    }
    return out
  }

  getWorkspace(index: string): WorkspaceDetail | null {
    this.syncHostFacts()
    const entry = this.entryByIndex(index)
    if (!entry) return null
    const prof = this.profileByKey(entry.key)
    const view = this.viewFor(entry, prof)
    const cfg = this.opts.getConfig()
    const usage = this.usage.window(
      this.opts.now(),
      cfg.workspace.autoPull.windowDays,
      hashKey(entry.key),
    )
    return projectDetail(
      entry,
      prof,
      view,
      this.opts.getPool(),
      cfg,
      usage,
      this.sessionCountOf(entry.key),
    )
  }

  /** 保存前预览（12 A17，纯函数无 IO）。 */
  previewWorkspace(
    index: string,
    patchInput: unknown,
  ): { ok: boolean; message?: string; preview?: WorkspacePreview } {
    this.syncHostFacts()
    const cfg = this.opts.getConfig()
    const validation = validatePatch(patchInput, cfg, this.opts.getPool().names.length)
    if (!validation.ok || !validation.patch)
      return { ok: false, message: validation.message ?? 'patch: invalid' }
    const entry = this.entryByIndex(index)
    if (!entry) return { ok: false, message: 'workspace: not found' }
    const prof = this.profileByKey(entry.key)
    const candidate = applyWorkspacePatch(prof, validation.patch, {
      key: entry.key,
      roots: [...entry.roots],
      now: this.opts.now(),
      defaultAutoPullMode: cfg.workspace.autoPull.mode,
    })
    if (isProfileTooLarge(candidate)) return { ok: false, message: 'patch: profile too large' }
    const view = composeWorkspaceView(
      entry.index,
      candidate,
      this.store.revision + 100_000,
      this.opts.getPool(),
      cfg,
    )
    return { ok: true, preview: projectPreview(view) }
  }

  protected async commitProfiles(
    nextProfiles: WorkspaceProfile[],
    now: number,
  ): Promise<{ ok: true } | { ok: false; code: string }> {
    const res = await persistWorkspaceStore(this.dataDir(), nextProfiles, now)
    if (!res.ok) {
      const limitReason = res.reason === 'store-too-large' || res.reason === 'too-many-profiles'
      const code = limitReason ? 'GW-E-309' : 'GW-E-611'
      this.opts.audit({
        kind: 'workspace_store_error',
        actor: 'system',
        reasonCode: code,
        detail: { reason: res.reason },
      })
      return { ok: false, code }
    }
    const wasDegraded = this.store.degraded !== 'none'
    this.store = {
      revision: this.store.revision + 1,
      profiles: nextProfiles,
      index: this.store.index,
      degraded: 'none',
    }
    this.rebuildIndex()
    if (wasDegraded)
      this.opts.audit({
        kind: 'workspace_store_recovered',
        actor: 'system',
        detail: { degraded: 'repaired' },
      })
    return { ok: true }
  }

  async putWorkspace(
    index: string,
    patchInput: unknown,
    opts: { ifMatch: number },
  ): Promise<WorkspaceResult> {
    return this.runExclusive(async () => {
      await this.init()
      this.syncHostFacts()
      const cfg = this.opts.getConfig()
      const now = this.opts.now()
      const poolSize = this.opts.getPool().names.length
      const validation = validatePatch(patchInput, cfg, poolSize)
      if (!validation.ok || !validation.patch) return { ok: false, code: 'GW-E-610' }
      const entry = this.entryByIndex(index)
      if (!entry) return { ok: false, code: 'GW-E-612' }
      const prof = this.profileByKey(entry.key)
      if (prof) {
        if (opts.ifMatch !== prof.revision)
          return { ok: false, code: 'GW-E-609', currentRevision: prof.revision }
      } else {
        if (opts.ifMatch !== 0) return { ok: false, code: 'GW-E-609', currentRevision: 0 }
        if (this.store.profiles.length >= cfg.workspace.maxWorkspaces)
          return { ok: false, code: 'GW-E-309' }
      }
      const next = applyWorkspacePatch(prof, validation.patch, {
        key: entry.key,
        roots: [...entry.roots],
        now,
        defaultAutoPullMode: cfg.workspace.autoPull.mode,
      })
      if (isProfileTooLarge(next)) return { ok: false, code: 'GW-E-610' }
      const nextProfiles = prof
        ? this.store.profiles.map((p) => (p.key === entry.key ? next : p))
        : [...this.store.profiles, next]
      const saved = await this.commitProfiles(nextProfiles, now)
      if (!saved.ok) return { ok: false, code: saved.code }
      const tighten = isTightening(prof, next)
      this.opts.audit({
        kind: 'workspace_profile_changed',
        actor: 'user',
        workspace: index,
        detail: { revision: next.revision, mode: next.mode, tighten },
      })
      const newEntry = this.entryByKey(entry.key)
      this.opts.onCommitted?.({
        key: entry.key,
        index: newEntry?.index ?? null,
        profile: next,
        prev: prof,
        tighten,
      })
      const detail = newEntry ? this.getWorkspace(newEntry.index) : null
      return { ok: true, ...(detail ? { detail } : {}) }
    })
  }

  async deleteWorkspace(index: string, opts: { ifMatch: number }): Promise<WorkspaceResult> {
    return this.runExclusive(async () => {
      await this.init()
      this.syncHostFacts()
      const now = this.opts.now()
      const entry = this.entryByIndex(index)
      if (!entry) return { ok: false, code: 'GW-E-612' }
      const prof = this.profileByKey(entry.key)
      if (!prof) return { ok: false, code: 'GW-E-612' }
      if (opts.ifMatch !== prof.revision)
        return { ok: false, code: 'GW-E-609', currentRevision: prof.revision }
      // v1.12：无活跃会话时删除后索引条目会消失，预先构造已删除档案摘要，保证 DELETE 契约始终返回摘要
      const deletedSummary = projectSummary(
        entry,
        prof,
        this.viewFor(entry, prof),
        this.sessionCountOf(entry.key),
      )
      // 空观察项在删除前移除，避免 commitProfiles 重建索引时把刚删除的已配置键复活为未配置观察项
      const emptyObserved = this.observed.get(entry.key)
      const removedEmptyObserved = emptyObserved !== undefined && emptyObserved.sessions.size === 0
      if (removedEmptyObserved) this.observed.delete(entry.key)
      const nextProfiles = this.store.profiles.filter((p) => p.key !== entry.key)
      const saved = await this.commitProfiles(nextProfiles, now)
      if (!saved.ok) {
        if (removedEmptyObserved && emptyObserved) this.observed.set(entry.key, emptyObserved)
        return { ok: false, code: saved.code }
      }
      this.opts.audit({
        kind: 'workspace_profile_changed',
        actor: 'user',
        workspace: index,
        detail: { revision: 0, deleted: true },
      })
      const newEntry = this.entryByKey(entry.key)
      this.opts.onCommitted?.({
        key: entry.key,
        index: newEntry?.index ?? null,
        profile: null,
        prev: prof,
        tighten: true,
      })
      const detail = newEntry ? this.getWorkspace(newEntry.index) : null
      return { ok: true, ...(detail ? { detail } : { summary: deletedSummary }) }
    })
  }
}
