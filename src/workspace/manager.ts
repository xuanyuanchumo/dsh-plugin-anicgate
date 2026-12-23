import type {
  AuditEvent,
  AutoPullMode,
  HostWorkspaceMeta,
  HostWorkspaceSyncInfo,
  WorkspaceDetail,
  WorkspacePreview,
  WorkspaceProfile,
  WorkspaceResolved,
  WorkspaceResult,
  WorkspaceSource,
  WorkspaceSummary,
} from '../contracts.js'
import type { Config } from '../config.js'
import type { HostWorkspaceFact, HostWorkspaceSource } from '../host/workspace-source.js'
import type { PoolSnapshot } from '../model/types.js'
import { cmpStr } from '../util/text.js'
import {
  canonicalizeWorkspacePath,
  makeWorkspaceKey,
  parentCanonical,
  parseWorkspaceKey,
} from './path.js'
import { loadWorkspaceStore, persistWorkspaceStore, resolveStoreDir } from './store.js'
import type {
  WorkspaceIndexEntry,
  WorkspaceKey,
  WorkspaceStoreState,
  WorkspaceView,
} from './types.js'
import { hashKey, WorkspaceUsageTracker } from './usage.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { effectivePinnedLimit } from '../shared/limits.js'
import {
  applyWorkspacePatch,
  composeWorkspaceView,
  isProfileTooLarge,
  isTightening,
  projectDetail,
  projectPreview,
  projectSummary,
  sortProfilesByIndex,
  validatePatch,
} from './view.js'

export interface WorkspaceManagerOptions {
  getConfig: () => Config
  getPool: () => PoolSnapshot
  now: () => number
  audit: (event: Omit<AuditEvent, 'ts'>) => void
  onCommitted?: (event: {
    key: string
    index: string | null
    profile: WorkspaceProfile | null
    prev: WorkspaceProfile | null
    tighten: boolean
  }) => void
  env?: NodeJS.ProcessEnv
  homeDir?: string
  /** v1.17：DSH 宿主工作区只读来源（缺失时保持 v1.16 行为）。 */
  hostWorkspaces?: HostWorkspaceSource
}

export interface ResolvedWorkspace {
  key: WorkspaceKey | null
  keyString: string | null
  index: string | null
  entry: WorkspaceIndexEntry | null
  profile: WorkspaceProfile | null
  view: WorkspaceView
  resolved: WorkspaceResolved | null
  source: WorkspaceSource
  degraded: boolean
}

interface ObservedEntry {
  keyObj: WorkspaceKey
  sessions: Set<string>
}

export interface ResolveOptions {
  hostId?: string
  sessionId?: string
  /** v1.11：该会话上一步绑定的工作空间 key；目录切换/失效时先解绑旧观察项，避免会话计数泄漏与索引陈旧。 */
  previousKey?: string | null
  source?: Exclude<WorkspaceSource, 'none'>
}

/**
 * 工作空间策略管理器：解析/合成/索引/持久化/自动拉取 的统一入口（12 A11/A13/A15/A16/A17）。
 * 纯计算部分在 path/view/usage；本类只做编排与先落盘后提交。
 */
export class WorkspaceManager {
  private store: WorkspaceStoreState = {
    revision: 0,
    profiles: [],
    index: new Map(),
    degraded: 'none',
  }
  private observed = new Map<string, ObservedEntry>()
  readonly usage: WorkspaceUsageTracker
  private initPromise: Promise<void> | null = null
  /** v1.10：首次解析后冻结存储目录，热改 storeDir 需重启才切换，避免内存态与磁盘目录分裂。 */
  private resolvedDataDir: string | null = null
  /** v1.9：串行化所有写事务（PUT/DELETE/建议处理/自动拉取），避免并发 If-Match 双通过导致丢失更新。 */
  private mutationChain: Promise<unknown> = Promise.resolve()
  /** v1.17：宿主工作区按规范键投影 + 上次同步签名（避免高频轮询重建索引）。 */
  private hostByKey = new Map<string, HostWorkspaceMeta>()
  private hostSig = ''

  constructor(private readonly opts: WorkspaceManagerOptions) {
    this.usage = new WorkspaceUsageTracker(() => this.dataDir())
  }

  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.mutationChain.then(task, task)
    this.mutationChain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  dataDir(): string {
    if (this.resolvedDataDir === null) {
      this.resolvedDataDir = resolveStoreDir(
        this.opts.getConfig().workspace.storeDir,
        this.opts.env,
      )
    }
    return this.resolvedDataDir
  }

  /**
   * 幂等初始化（v1.8：缓存进行中的 Promise，消除并发 init/写入竞态；失败时清空以便重试）。
   */
  init(): Promise<void> {
    if (this.initPromise) return this.initPromise
    const p = (async (): Promise<void> => {
      const loaded = await loadWorkspaceStore(this.dataDir())
      await this.usage.load()
      this.store = {
        revision: 1,
        profiles: loaded.profiles,
        index: new Map(),
        degraded: loaded.degraded,
      }
      this.rebuildIndex()
      if (loaded.degraded !== 'none') {
        this.opts.audit({
          kind: 'workspace_store_recovered',
          actor: 'system',
          detail: { degraded: loaded.degraded },
        })
      }
    })()
    this.initPromise = p.catch((err: unknown) => {
      this.initPromise = null
      throw err
    })
    return this.initPromise
  }

  /** 测试用：同步注入状态（跳过磁盘）。 */
  resetForTest(
    profiles: WorkspaceProfile[] = [],
    degraded: WorkspaceStoreState['degraded'] = 'none',
  ): void {
    this.initPromise = Promise.resolve()
    this.mutationChain = Promise.resolve()
    this.observed.clear()
    this.hostByKey = new Map()
    this.hostSig = ''
    this.store = { revision: 1, profiles, index: new Map(), degraded }
    this.rebuildIndex()
  }

  storeState(): WorkspaceStoreState {
    return this.store
  }

  private profileByKey(key: string): WorkspaceProfile | null {
    return this.store.profiles.find((p) => p.key === key) ?? null
  }

  private rebuildIndex(hostAlreadySynced = false): void {
    if (!hostAlreadySynced) this.refreshHostCache()
    const entries: WorkspaceIndexEntry[] = []
    const seenKeys = new Set<string>()
    for (const prof of this.store.profiles) {
      seenKeys.add(prof.key)
      const parsed = parseWorkspaceKey(prof.key)
      const kind = parsed?.kind ?? 'local'
      const canonical = parsed?.canonical ?? prof.key
      const hostId = parsed?.hostId
      const hostWorkspace = this.hostByKey.get(prof.key)
      entries.push({
        index: '',
        key: prof.key,
        pathTail: this.tailOf(canonical),
        displayName:
          prof.displayName && prof.displayName.length > 0
            ? prof.displayName
            : hostWorkspace?.title || this.tailOf(canonical) || canonical,
        ...(hostId !== undefined ? { hostId } : {}),
        ...(hostWorkspace !== undefined ? { hostWorkspace: { ...hostWorkspace } } : {}),
        roots: [...prof.roots],
        canonical,
        kind,
        configured: true,
      })
    }
    for (const [key, obs] of this.observed) {
      if (seenKeys.has(key)) continue
      seenKeys.add(key)
      const hostWorkspace = this.hostByKey.get(key)
      entries.push({
        index: '',
        key,
        pathTail: obs.keyObj.pathTail,
        displayName: hostWorkspace?.title || obs.keyObj.pathTail,
        ...(obs.keyObj.hostId !== undefined ? { hostId: obs.keyObj.hostId } : {}),
        ...(hostWorkspace !== undefined ? { hostWorkspace: { ...hostWorkspace } } : {}),
        roots: [obs.keyObj.canonical],
        canonical: obs.keyObj.canonical,
        kind: obs.keyObj.kind,
        configured: false,
      })
    }
    // v1.17：宿主工作区（即使本地尚无会话/未配置档案）作为未配置条目并入索引
    for (const [key, meta] of this.hostByKey) {
      if (seenKeys.has(key)) continue
      seenKeys.add(key)
      const parsed = parseWorkspaceKey(key)
      if (!parsed) continue
      const canon = canonicalizeWorkspacePath(parsed.canonical, { homeDir: this.opts.homeDir })
      entries.push({
        index: '',
        key,
        pathTail: canon?.pathTail ?? parsed.canonical,
        displayName: meta.title || canon?.pathTail || parsed.canonical,
        ...(parsed.hostId !== undefined ? { hostId: parsed.hostId } : {}),
        hostWorkspace: { ...meta },
        roots: [parsed.canonical],
        canonical: parsed.canonical,
        kind: parsed.kind,
        configured: false,
      })
    }
    const sorted = sortProfilesByIndex(entries)
    const index = new Map<string, WorkspaceIndexEntry>()
    sorted.forEach((entry, i) => {
      index.set(`w${i + 1}`, { ...entry, index: `w${i + 1}` })
    })
    // 仅在索引变化时递增 revision（视图缓存失效依据）
    const sigOf = (e: WorkspaceIndexEntry): string =>
      `${e.key}:${e.configured}:${e.displayName}:${e.hostWorkspace?.id ?? ''}:${e.hostWorkspace?.title ?? ''}:${e.hostWorkspace?.sessionCount ?? ''}`
    const sig = [...index.entries()].map(([i, e]) => `${i}:${sigOf(e)}`).join('|')
    const prevSig = [...this.store.index.entries()].map(([i, e]) => `${i}:${sigOf(e)}`).join('|')
    const changed = sig !== prevSig
    this.store = {
      ...this.store,
      index,
      revision: changed ? this.store.revision + 1 : this.store.revision,
    }
  }

  /** 构建宿主工作区投影（不触发索引重建）。 */
  private computeHostFacts(): { sig: string; byKey: Map<string, HostWorkspaceMeta> } {
    const src = this.opts.hostWorkspaces
    if (!src) return { sig: '', byKey: new Map() }
    let facts: readonly HostWorkspaceFact[] = []
    try {
      facts = src.read()
    } catch {
      facts = []
    }
    const byKey = new Map<string, HostWorkspaceMeta>()
    for (const fact of facts) {
      const c = canonicalizeWorkspacePath(fact.path, { homeDir: this.opts.homeDir })
      if (!c) continue
      const key = makeWorkspaceKey(c).key
      if (byKey.has(key)) continue
      byKey.set(key, {
        id: fact.id,
        title: fact.title,
        sessionCount: fact.sessionCount,
        ...(fact.createdAt !== undefined ? { createdAt: fact.createdAt } : {}),
        ...(fact.updatedAt !== undefined ? { updatedAt: fact.updatedAt } : {}),
      })
    }
    const sig = [...byKey.entries()]
      .sort(([a], [b]) => cmpStr(a, b))
      .map(
        ([key, meta]) =>
          `${key}::${meta.id}::${meta.title}::${meta.sessionCount}::${meta.updatedAt ?? ''}`,
      )
      .join('\n')
    return { sig, byKey }
  }

  private refreshHostCache(): void {
    const next = this.computeHostFacts()
    this.hostByKey = next.byKey
    this.hostSig = next.sig
  }

  /** v1.17：宿主工作区变化时按需重建索引；无变化时保持 revision 稳定。 */
  private syncHostFacts(): void {
    if (!this.opts.hostWorkspaces) return
    const next = this.computeHostFacts()
    if (next.sig === this.hostSig) return
    this.hostByKey = next.byKey
    this.hostSig = next.sig
    this.rebuildIndex(true)
  }

  /** v1.17：宿主工作区同步能力与数量（/workspaces 与 /status 共用）。 */
  hostStatus(): HostWorkspaceSyncInfo {
    this.syncHostFacts()
    let supported = false
    try {
      supported = this.opts.hostWorkspaces?.supported() ?? false
    } catch {
      supported = false
    }
    return { supported, synced: this.hostByKey.size }
  }

  private tailOf(canonical: string): string {
    const c = canonicalizeWorkspacePath(canonical)
    if (c) return c.pathTail
    return canonical
  }

  /** 由宿主目录事实解析（12 A11 纯路径部分）；未启用或事实不可用 → inherit。 */
  resolveFact(
    raw: string | null,
    source: WorkspaceSource,
    opts: ResolveOptions = {},
  ): ResolvedWorkspace {
    const cfg = this.opts.getConfig()
    const pool = this.opts.getPool()
    const releasePrevious = (nextKey: string | null): void => {
      if (opts.previousKey && opts.sessionId && opts.previousKey !== nextKey)
        this.releaseSessionAt(opts.previousKey, opts.sessionId)
    }
    if (!cfg.workspace.enabled || raw === null) {
      releasePrevious(null)
      return this.inherit(source, cfg, pool)
    }
    const canon = canonicalizeWorkspacePath(raw, { homeDir: this.opts.homeDir })
    if (!canon) {
      releasePrevious(null)
      return this.inherit(source, cfg, pool)
    }

    let keyObj = makeWorkspaceKey(canon, opts.hostId)
    if (cfg.workspace.matchMode === 'nearest-ancestor' && this.profileByKey(keyObj.key) === null) {
      let cursor = parentCanonical(canon.canonical)
      let guard = 0
      while (cursor !== null && guard < 64) {
        guard += 1
        const parentKey = opts.hostId ? `H:${opts.hostId}:${cursor}` : `L:${cursor}`
        if (this.profileByKey(parentKey) !== null) {
          const pc = canonicalizeWorkspacePath(cursor, { homeDir: this.opts.homeDir })
          if (pc) keyObj = makeWorkspaceKey(pc, opts.hostId)
          break
        }
        cursor = parentCanonical(cursor)
      }
    }
    releasePrevious(keyObj.key)
    this.observe(keyObj, opts.sessionId)
    const prof = this.profileByKey(keyObj.key)
    const entry = this.entryByKey(keyObj.key)
    const index = entry?.index ?? null
    const view = composeWorkspaceView(index, prof, this.store.revision, pool, cfg)
    const resolved: WorkspaceResolved | null = entry
      ? {
          index: entry.index,
          mode: prof?.mode ?? 'inherit',
          source,
          ...(opts.hostId !== undefined ? { hostId: opts.hostId } : {}),
        }
      : null
    return {
      key: keyObj,
      keyString: keyObj.key,
      index,
      entry,
      profile: prof,
      view,
      resolved,
      source: entry ? source : 'none',
      degraded: false,
    }
  }

  private inherit(source: WorkspaceSource, cfg: Config, pool: PoolSnapshot): ResolvedWorkspace {
    const view = composeWorkspaceView(null, null, this.store.revision, pool, cfg)
    return {
      key: null,
      keyString: null,
      index: null,
      entry: null,
      profile: null,
      view,
      resolved: null,
      source,
      degraded: true,
    }
  }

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

  private entryByKey(key: string): WorkspaceIndexEntry | null {
    for (const entry of this.store.index.values()) if (entry.key === key) return entry
    return null
  }

  private entryByIndex(index: string): WorkspaceIndexEntry | null {
    return this.store.index.get(index) ?? null
  }

  private sessionCountOf(key: string): number {
    const observed = this.observed.get(key)?.sessions.size ?? 0
    const host = this.hostByKey.get(key)?.sessionCount ?? 0
    return Math.max(observed, host)
  }

  private viewFor(entry: WorkspaceIndexEntry, prof: WorkspaceProfile | null): WorkspaceView {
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

  private async commitProfiles(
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
