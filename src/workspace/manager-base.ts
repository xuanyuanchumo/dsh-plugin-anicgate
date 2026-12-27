import type {
  AuditEvent,
  HostWorkspaceMeta,
  HostWorkspaceSyncInfo,
  WorkspaceProfile,
  WorkspaceResolved,
  WorkspaceSource,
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
import { loadWorkspaceStore, resolveStoreDir } from './store.js'
import type {
  WorkspaceIndexEntry,
  WorkspaceKey,
  WorkspaceStoreState,
  WorkspaceView,
} from './types.js'
import { WorkspaceUsageTracker } from './usage.js'
import { composeWorkspaceView, sortProfilesByIndex } from './view.js'
import { sessionRefOf } from '../shared/session-ref.js'
import type { SessionMemberLocation, WorkspaceSessionsSnapshot } from './types.js'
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
export abstract class WorkspaceManagerBase {
  protected abstract releaseSessionAt(key: string, sessionId: string): boolean
  protected abstract observe(keyObj: WorkspaceKey, sessionId?: string): void
  protected abstract entryByKey(key: string): WorkspaceIndexEntry | null
  protected abstract entryByIndex(index: string): WorkspaceIndexEntry | null

  protected store: WorkspaceStoreState = {
    revision: 0,
    profiles: [],
    index: new Map(),
    degraded: 'none',
  }
  protected observed = new Map<string, ObservedEntry>()
  readonly usage: WorkspaceUsageTracker
  protected initPromise: Promise<void> | null = null
  /** v1.10：首次解析后冻结存储目录，热改 storeDir 需重启才切换，避免内存态与磁盘目录分裂。 */
  protected resolvedDataDir: string | null = null
  /** v1.9：串行化所有写事务（PUT/DELETE/建议处理/自动拉取），避免并发 If-Match 双通过导致丢失更新。 */
  protected mutationChain: Promise<unknown> = Promise.resolve()
  /** v1.17：宿主工作区按规范键投影 + 上次同步签名（避免高频轮询重建索引）。 */
  protected hostByKey = new Map<string, HostWorkspaceMeta>()
  protected hostSig = ''

  constructor(protected readonly opts: WorkspaceManagerOptions) {
    this.usage = new WorkspaceUsageTracker(() => this.dataDir())
  }

  protected runExclusive<T>(task: () => Promise<T>): Promise<T> {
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

  protected profileByKey(key: string): WorkspaceProfile | null {
    return this.store.profiles.find((p) => p.key === key) ?? null
  }

  protected rebuildIndex(hostAlreadySynced = false): void {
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
      `${e.key}:${e.configured}:${e.displayName}:${e.hostWorkspace?.id ?? ''}:${e.hostWorkspace?.title ?? ''}:${e.hostWorkspace?.sessionCount ?? ''}:${(e.hostWorkspace?.sessions ?? []).map((s) => `${s.ref}:${s.presetId ?? ''}:${s.createdAt ?? ''}`).join(',')}`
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
  protected computeHostFacts(): { sig: string; byKey: Map<string, HostWorkspaceMeta> } {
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
      const sessions = (fact.sessions ?? [])
        .filter((s) => typeof s.ref === 'string' && s.ref.length > 0)
        .map((s) => ({
          ref: s.ref,
          ...(s.presetId ? { presetId: s.presetId } : {}),
          ...(s.createdAt ? { createdAt: s.createdAt } : {}),
        }))
      byKey.set(key, {
        id: fact.id,
        title: fact.title,
        sessionCount: fact.sessionCount,
        ...(sessions.length > 0 ? { sessions } : {}),
        ...(fact.createdAt !== undefined ? { createdAt: fact.createdAt } : {}),
        ...(fact.updatedAt !== undefined ? { updatedAt: fact.updatedAt } : {}),
      })
    }
    const sig = [...byKey.entries()]
      .sort(([a], [b]) => cmpStr(a, b))
      .map(
        ([key, meta]) =>
          `${key}::${meta.id}::${meta.title}::${meta.sessionCount}::${meta.updatedAt ?? ''}::${(meta.sessions ?? []).map((s) => `${s.ref}:${s.presetId ?? ''}:${s.createdAt ?? ''}`).join(',')}`,
      )
      .join('\n')
    return { sig, byKey }
  }

  protected refreshHostCache(): void {
    const next = this.computeHostFacts()
    this.hostByKey = next.byKey
    this.hostSig = next.sig
  }

  /** v1.17：宿主工作区变化时按需重建索引；无变化时保持 revision 稳定。 */
  protected syncHostFacts(): void {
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

  protected tailOf(canonical: string): string {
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

  /**
   * v1.38：某工作空间的会话成员（宿主有序成员优先，其次仅网关观测会话；按 sessionRef 去重）。
   * 不返回原始 sessionId/路径；未找到工作空间索引时返回 null。
   */
  workspaceSessionMembers(index: string): WorkspaceSessionsSnapshot | null {
    this.syncHostFacts()
    const entry = this.entryByIndex(index)
    if (!entry) return null
    const hostMeta = this.hostByKey.get(entry.key)
    const members: WorkspaceSessionsSnapshot['members'] = []
    const seen = new Set<string>()
    for (const s of hostMeta?.sessions ?? []) {
      if (seen.has(s.ref)) continue
      seen.add(s.ref)
      members.push({
        ref: s.ref,
        source: 'host',
        ...(s.presetId ? { presetId: s.presetId } : {}),
        ...(s.createdAt ? { createdAt: s.createdAt } : {}),
      })
    }
    const obs = this.observed.get(entry.key)
    let observedCount = 0
    if (obs) {
      for (const sessionId of obs.sessions) {
        const ref = sessionRefOf(sessionId)
        if (!ref) continue
        observedCount += 1
        if (seen.has(ref)) continue
        seen.add(ref)
        members.push({ ref, source: 'observed' })
      }
    }
    return {
      index: entry.index,
      workspaceTitle: entry.displayName,
      ...(hostMeta ? { hostWorkspace: { ...hostMeta } } : {}),
      members,
      observedCount,
    }
  }

  /** v1.38：跨工作空间按 sessionRef 定位会话（宿主成员优先，其次网关观测记录）。 */
  locateSessionMember(ref: string): SessionMemberLocation | null {
    this.syncHostFacts()
    for (const entry of this.store.index.values()) {
      const host = this.hostByKey.get(entry.key)
      const hit = host?.sessions?.find((s) => s.ref === ref)
      if (hit) {
        return {
          ref,
          index: entry.index,
          workspaceTitle: entry.displayName,
          hostWorkspaceId: host!.id,
          source: 'host',
          ...(hit.presetId ? { presetId: hit.presetId } : {}),
          ...(hit.createdAt ? { createdAt: hit.createdAt } : {}),
        }
      }
    }
    for (const [key, obs] of this.observed) {
      for (const sessionId of obs.sessions) {
        if (sessionRefOf(sessionId) !== ref) continue
        const entry = this.entryByKey(key)
        return {
          ref,
          index: entry?.index ?? null,
          ...(entry ? { workspaceTitle: entry.displayName } : {}),
          source: 'observed',
        }
      }
    }
    return null
  }

  protected inherit(source: WorkspaceSource, cfg: Config, pool: PoolSnapshot): ResolvedWorkspace {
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
}
