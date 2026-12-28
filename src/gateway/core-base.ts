/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：核心状态、构造与持久化/初始化生命周期。 */
import type { BlockCode, DiagnosticsError, SessionToolsetOverrideView } from '../contracts.js'
import { API_VERSION } from '../contracts.js'
import { normalizeConfig, type Config } from '../config.js'
import type { HostCapabilities, HostAdapter } from '../host/adapter.js'
import type { EventSubscribe } from '../host/adapter.js'
import { HostAdapter as DefaultAdapter } from '../host/adapter.js'
import { emptyHostPluginCatalog, type HostPluginCatalog } from '../host/plugin-catalog.js'
import { AuditLog } from '../metrics/audit.js'
import { Metrics } from '../metrics/metrics.js'
import { StepBuffer } from '../metrics/steps.js'
import { GatewayLogger } from '../shared/logger.js'
import { redactText } from '../shared/redact.js'
import type { Decision, PoolSnapshot, SessionState } from '../model/types.js'
import { PoolRegistry, type HostToolDef } from '../pool/pool.js'
import { SessionStore, type SessionEntry } from '../session/session.js'
import { SessionToolsetStore } from '../session/toolset-store.js'
import { StateStore, isValidSessionSnapshot, sessionToSnapshot } from '../storage/state-store.js'
import { WorkspaceManager } from '../workspace/manager.js'
import type { WorkspaceView } from '../workspace/types.js'
import { type AgentLike, type GatewayCoreOptions, DEFAULT_CAPS } from './core-helpers.js'

export abstract class GatewayCoreBase {
  protected abstract primeSessionRestriction(entry: SessionEntry, agent: AgentLike): void
  protected abstract onConfigApplied(workspaceChanged?: boolean, modeChanged?: boolean): void
  protected abstract disposeAdapter(rt: SessionEntry['runtime']): void
  protected abstract cleanupEntry(entry: SessionEntry, reason: 'disposed' | 'evicted'): void
  protected abstract attachAgent(entry: SessionEntry, agent: AgentLike): void
  protected abstract observeHostDefs(defs: readonly HostToolDef[]): void
  protected abstract sweepPending(): void
  protected abstract recordError(scope: string, err: unknown, code?: string): void
  protected abstract flushUsage(): Promise<void>
  protected abstract hiddenCallVerdict(
    agentId: string,
    name: string,
  ): { allow: boolean; reason?: string; code?: BlockCode }
  /** v1.42：全局 tools/pre-execute 单监听入口，按 exec.agent 路由到实际会话。 */
  protected abstract handleHostPreExecute(exec: unknown, next: unknown): Promise<unknown>
  protected abstract visibleCall(agentId: string, name: string): void
  protected abstract visibleSetOf(
    state: SessionState,
    view: WorkspaceView | null,
    pool: PoolSnapshot,
  ): Set<string>
  protected abstract hostUniverseKey(
    agent?: AgentLike,
    exempt?: ReadonlySet<string>,
    extraSeen?: ReadonlySet<string>,
  ): string
  protected abstract denyKeyOf(visible: ReadonlySet<string>, allNames: readonly string[]): string
  protected abstract readHostVisibleNames(agent: AgentLike): string[] | null
  protected abstract verifyAppliedSet(agent: AgentLike, entry: SessionEntry): void
  protected abstract tryProbeDegraded(
    agent: AgentLike,
    entry: SessionEntry,
    view: WorkspaceView | null,
  ): boolean
  protected abstract applyVisibility(
    entry: SessionEntry,
    agent: AgentLike,
    view: WorkspaceView | null,
  ): boolean
  protected abstract readWorkspaceFact(agent: AgentLike): {
    raw: string | null
    source: 'workingDirectory' | 'sessionHeader' | 'none'
    hostId?: string
  }
  protected abstract onWorkspaceCommitted(evt: {
    key: string
    index: string | null
    profile: unknown
    tighten: boolean
  }): void

  readonly apiVersion = API_VERSION
  protected cfg: Config
  readonly auditLog: AuditLog
  readonly metrics = new Metrics()
  /** v1.27：统一结构化日志（级别/脱敏/限流/环形缓冲）。 */
  readonly log: GatewayLogger
  /** v1.27：步骤摘要环形缓冲与 churn 告警（GW-FR-011）。 */
  readonly stepBuffer: StepBuffer
  protected readonly errors = new Map<string, DiagnosticsError>()
  readonly pool: PoolRegistry
  readonly sessions: SessionStore
  readonly workspace: WorkspaceManager
  /** v1.39：会话级最小工具集覆盖存储（session-toolsets.json）。 */
  protected readonly sessionToolsets = new SessionToolsetStore()
  protected readonly adapter: HostAdapter
  protected readonly now: () => number
  protected readonly toolsSource?: () => HostToolDef[]
  /** v1.22：宿主各 Agent Preset 作用域直接可见的工具名（由异步采集刷新）。 */
  protected hostPresetTools: Record<string, string[]> = {}
  protected hostRootTools = new Set<string>()
  protected readonly resolvePresetId?: (agent: AgentLike) => string | null
  /** v1.8：deferLoading 为观测能力位，观察到宿主工具声明后置 true。 */
  protected capabilities: HostCapabilities
  protected readonly deferredSeen = new Set<string>()
  protected readonly guidanceUnreadableSeen = new Set<string>()
  protected readonly hostOn?: EventSubscribe
  /** v1.42：插件级唯一全局 tools/pre-execute 订阅 disposer（hot reload/dispose 时释放）。 */
  protected hostPreExecuteDisposer: (() => void) | null = null
  protected readonly agentRefs = new Map<string, AgentLike>()
  protected readonly lastDecisions = new Map<string, Decision>()
  protected readonly views = new Map<string, WorkspaceView>()
  /** v1.19：宿主已安装插件目录（由 index.ts 从 pluginInventory/bundles/loader 动态采集）。 */
  protected hostPluginCatalog: HostPluginCatalog = emptyHostPluginCatalog()
  protected configRevision = 1
  protected poolVersionChecked = -1
  /** v1.13：未观测到 tools/change 时的每步快照轮询兜底（GW-FR-001 / 12 A1，50 ms 节流）。 */
  protected toolsChangeSeen = false
  protected toolsPollAt: number | null = null
  protected usageCounter = 0
  protected inited: Promise<void> | null = null
  protected cfgApplyHook?: (next: Config) => void
  protected readonly configUpdatedHooks: Array<(next: Config, prev: Config) => void> = []
  protected adapterDegraded = false
  protected degradedReason: string | undefined
  protected nextProbeAt = 0
  protected probeAttempt = 0
  /** v1.10：生命周期静默门禁 —— dispose 后拒绝新任务，并等待在途任务/写盘收敛。 */
  protected disposed = false
  protected disposePromise: Promise<void> | null = null
  protected readonly pendingTasks = new Set<Promise<unknown>>()
  /** v1.25：状态持久化存储（stateDir 缺省时为 null，所有写盘路径自动降级为纯内存）。 */
  protected readonly stateStore: StateStore | null
  /** v1.28：持久化存储实际完成加载尝试（成功或降级失败）；禁用态保持 false，支持运行期热启用后加载。 */
  protected persistenceLoaded = false
  protected persistenceLoading: Promise<void> | null = null
  protected stateStoreDegraded: 'none' | 'backup' | 'reset' = 'none'
  protected readonly disposeBudgetMs: number
  protected poolCacheTimer: ReturnType<typeof setTimeout> | null = null

  constructor(opts: GatewayCoreOptions = {}) {
    this.now = opts.now ?? (() => Date.now())
    this.capabilities = { ...(opts.capabilities ?? DEFAULT_CAPS) }
    this.hostOn = opts.hostOn
    this.resolvePresetId = opts.resolvePresetId
    this.disposeBudgetMs = Math.max(20, Math.min(8000, Math.floor(opts.disposeBudgetMs ?? 4000)))
    this.adapter = opts.adapter ?? new DefaultAdapter()
    const normalized = normalizeConfig(opts.config ?? {})
    this.cfg = normalized.config
    this.log =
      opts.logger ??
      new GatewayLogger({
        ...(opts.logSink ? { sink: opts.logSink } : {}),
        now: this.now,
        infoEnabled: () => this.cfg.audit.logToHost,
      })
    this.stepBuffer = new StepBuffer(
      () => this.cfg.metrics.stepBufferSize,
      () => this.cfg.metrics.churnWarnPer20Steps,
      this.now,
    )
    const initErrors = normalized.errors
    if (
      typeof opts.initialConfigRevision === 'number' &&
      Number.isFinite(opts.initialConfigRevision) &&
      opts.initialConfigRevision >= 1
    ) {
      this.configRevision = Math.floor(opts.initialConfigRevision)
    }
    this.cfgApplyHook = opts.applyConfig
    this.auditLog = new AuditLog({
      now: this.now,
      maxEntries: () => this.cfg.audit.maxEntries,
      retentionDays: () => this.cfg.audit.retentionDays,
      onEvent: (ev) => {
        if (!this.cfg.audit.logToHost) return
        // v1.27：统一日志取代直接宿主 logger 调用；仅输出结构化字段（kind/tool/reason/workspace 索引）。
        if (ev.kind !== 'active_set_changed') {
          this.log.info('audit', {
            kind: ev.kind,
            ...(ev.tool ? { tool: ev.tool } : {}),
            ...(ev.reasonCode ? { reason: ev.reasonCode } : {}),
            ...(ev.workspace ? { workspace: ev.workspace } : {}),
          })
        }
        opts.onAudit?.(ev)
      },
      onChange: () => this.scheduleStatePersist(),
    })
    this.pool = new PoolRegistry(this.cfg, {
      now: this.now,
      onAudit: (ev) => this.auditLog.push(ev),
      onCacheDirty: () => this.schedulePoolCachePersist(),
    })
    this.stateStore = opts.stateDir
      ? new StateStore({
          dir: opts.stateDir,
          now: this.now,
          debounceMs: () => this.cfg.persistence.flushDebounceMs,
          ttlMs: () => this.cfg.persistence.sessionTtlHours * 3_600_000,
          maxSnapshots: () => this.cfg.persistence.maxSessionSnapshots,
          onWriteFailed: (failures) => {
            this.recordError('state_store_write', new Error('state_persist_failed'), undefined)
            this.log.warn('state_write_failed', { failures }, { throttleKey: 'state_write_failed' })
          },
        })
      : null
    for (const e of initErrors) {
      this.auditLog.push({
        kind: 'config_invalid',
        actor: 'system',
        reasonCode: 'GW-E-601',
        detail: { path: e.slice(0, 60) },
      })
    }
    this.sessions = new SessionStore({
      maxSessions: () => this.cfg.maxSessions,
      now: this.now,
      onEvict: (entry) => this.cleanupEntry(entry, 'evicted'),
    })
    this.workspace = new WorkspaceManager({
      getConfig: () => this.cfg,
      getPool: () => this.pool.current(),
      now: this.now,
      audit: (ev) => this.auditLog.push(ev),
      onCommitted: (evt) => this.onWorkspaceCommitted(evt),
      env: opts.env,
      homeDir: opts.homeDir,
      hostWorkspaces: opts.hostWorkspaces,
    })
    this.toolsSource = opts.toolsSource
    if (this.hostOn) {
      try {
        const dispose = this.hostOn('tools/pre-execute', ((exec: unknown, next: unknown) =>
          this.handleHostPreExecute(exec, next)) as never)
        this.hostPreExecuteDisposer = typeof dispose === 'function' ? dispose : null
      } catch (err) {
        // 全局订阅失败：关闭能力位并回退到每 Agent scopeTools.on（若宿主提供）
        this.capabilities.preExecute = false
        this.metrics.inc('pre_execute_subscribe_failed_total')
        this.recordError('pre_execute_subscribe', err)
      }
    }
  }

  /** v1.42：释放插件级全局 pre-execute 监听，确保热重载/退出不留残余回调。 */
  protected disposeHostPreExecute(): void {
    const dispose = this.hostPreExecuteDisposer
    this.hostPreExecuteDisposer = null
    if (!dispose) return
    try {
      dispose()
    } catch (err) {
      this.metrics.inc('hook_dispose_failed_total')
      this.recordError('pre_execute_dispose', err)
    }
  }

  /** v1.39：从独立覆盖存储读取会话 delta（不存在时返回继承默认 revision 0）。 */
  protected sessionOverrideOf(ref: string): SessionToolsetOverrideView {
    const e = this.sessionToolsets.view(ref)
    return { mode: e.mode, revision: e.revision, added: e.added, removed: e.removed }
  }

  init(): Promise<void> {
    if (!this.inited) {
      this.inited = (async () => {
        await this.initPersistence()
        await this.workspace.init()
        try {
          await this.sessionToolsets.load(this.workspace.dataDir())
        } catch (err: unknown) {
          this.recordError('session_toolset_store', err)
          this.log.warn(
            'session_toolset_store_failed',
            { error: redactText(err, 80) },
            { throttleKey: 'session_toolset_store' },
          )
        }
      })().catch((err: unknown) => {
        this.metrics.inc('workspace_init_failed_total')
        this.recordError('workspace_init', err)
        this.auditLog.push({
          kind: 'workspace_init_failed',
          actor: 'system',
          detail: { error: redactText(err, 60) },
        })
        // v1.11：初始化失败后清空缓存，后续 ready/onPreStep 可重试（与 WorkspaceManager.init 语义一致）
        this.inited = null
      })
    }
    return this.inited
  }

  /**
   * v1.28：持久化加载入口（幂等，不抛错）。
   * - 禁用态直接返回且不置 loaded：运行期经 patchConfig 热启用时可再次进入并真正从磁盘加载；
   * - 并发调用复用同一在途 Promise，避免重复读盘/重复恢复。
   */

  protected initPersistence(): Promise<void> {
    if (!this.stateStore) return Promise.resolve()
    if (!this.cfg.persistence.enabled) return Promise.resolve()
    if (this.persistenceLoaded) return Promise.resolve()
    if (this.persistenceLoading) return this.persistenceLoading
    this.persistenceLoading = this.loadPersistence().finally(() => {
      this.persistenceLoading = null
    })
    return this.persistenceLoading
  }

  protected async loadPersistence(): Promise<void> {
    const store = this.stateStore
    if (!store) return
    try {
      const res = await store.load()
      this.persistenceLoaded = true
      this.stateStoreDegraded = res.degraded
      if (res.degraded !== 'none') {
        this.metrics.inc('state_store_degraded_total')
        this.auditLog.push({
          kind: 'state_store_degraded',
          actor: 'system',
          detail: { degraded: res.degraded, sessions: res.sessions },
        })
      }
      if (this.cfg.persistence.cacheEnabled) {
        const cache = store.getPoolCache()
        if (cache) this.pool.loadCache(cache)
      }
      if (this.cfg.persistence.auditEnabled) {
        const restored = this.auditLog.restore(store.getAudit())
        if (restored > 0) this.metrics.inc('audit_restored_total', undefined, restored)
      }
      // 审计按需 provider，避免每次 push 复制整表；仅在 flush 时序列化。
      // v1.28：auditEnabled=false 时保留加载时的磁盘审计快照，不以空数组覆盖历史；热开启后由 syncPersistenceConfig 合并。
      const loadedAudit = store.getAudit()
      store.setAuditProvider(() => {
        if (!this.cfg.persistence.enabled) return []
        if (this.cfg.persistence.auditEnabled) return this.auditLog.allEvents()
        return loadedAudit
      })
      // v1.28：运行期热启用时可能已有活跃会话：以内存实时状态为准，禁止磁盘旧快照回盖，并把当前状态纳入待落盘。
      const live = this.sessions.list()
      for (const entry of live) {
        entry.runtime.restoreChecked = true
        this.persistSessionEntry(entry)
      }
      if (res.loaded) this.metrics.inc('state_store_loaded_total', undefined, res.sessions)
    } catch (err) {
      this.persistenceLoaded = true
      this.stateStoreDegraded = 'reset'
      this.metrics.inc('state_store_load_failed_total')
      this.recordError('state_store_load', err)
    }
  }

  /** v1.25：审计/会话状态变化 → 防抖落盘（未加载完成前不写，避免覆盖磁盘旧状态）。 */
  protected scheduleStatePersist(): void {
    if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return
    this.stateStore.touch()
  }

  /** v1.25：池元数据/token 缓存变化 → 更新状态存储并防抖落盘。 */
  protected schedulePoolCachePersist(): void {
    if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return
    if (!this.cfg.persistence.cacheEnabled) return
    // v1.26：合并同一批 rebuild/declare 的缓存变更，避免每次 miss 都 exportCache（O(N²) 拷贝）。
    if (this.poolCacheTimer) return
    this.poolCacheTimer = setTimeout(() => {
      this.poolCacheTimer = null
      if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return
      if (!this.cfg.persistence.cacheEnabled) return
      try {
        this.stateStore.setPoolCache(this.pool.exportCache())
      } catch (err) {
        this.metrics.inc('pool_cache_persist_failed_total')
        this.recordError('pool_cache_persist', err)
      }
    }, 50)
    if (typeof (this.poolCacheTimer as { unref?: () => void }).unref === 'function')
      (this.poolCacheTimer as unknown as { unref: () => void }).unref()
  }

  protected persistSessionEntry(entry: SessionEntry): void {
    if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return
    try {
      const snap = sessionToSnapshot(entry.state, entry.runtime.callCounts, this.now())
      this.stateStore.putSession(snap)
    } catch (err) {
      this.metrics.inc('session_persist_failed_total')
      this.recordError('session_persist', err)
    }
  }

  /** v1.25：会话首次创建时尝试从持久化快照恢复状态（内存淘汰/热重载/重启续跑闭环）。 */
  protected restoreSessionIfPossible(entry: SessionEntry): void {
    const rt = entry.runtime
    if (rt.restoreChecked) return
    if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return
    rt.restoreChecked = true
    const snap = this.stateStore.getSession(entry.agentId)
    if (!snap) return
    const ttlMs = this.cfg.persistence.sessionTtlHours * 3_600_000
    if (!isValidSessionSnapshot(snap, this.now(), ttlMs)) return
    const st = entry.state
    st.baseSet = [...snap.baseSet]
    st.activeSet = new Set(snap.activeSet)
    st.suspended = new Set(snap.suspended)
    st.denied = new Set(snap.denied)
    st.feedbackQueue = [...snap.feedbackQueue]
    st.promotedTools = new Set(snap.promotedTools)
    st.deactivated = new Set(snap.deactivated)
    st.manualActivated = new Set(snap.manualActivated)
    st.feedbackActivated = new Set(snap.feedbackActivated)
    st.workspaceKey = snap.workspaceKey
    st.workspaceRevision = snap.workspaceRevision
    st.pinnedSnapshot = [...snap.pinnedSnapshot]
    st.steps = snap.steps
    st.lastStepKey = snap.lastStepKey
    st.appliedNames = snap.appliedNames ? [...snap.appliedNames] : null
    st.appliedFingerprint = snap.appliedFingerprint
    st.cooldownRemaining = snap.cooldownRemaining
    st.cacheHitStreak = snap.cacheHitStreak
    st.fingerprintChanges = snap.fingerprintChanges
    st.effectiveToolBudget = snap.effectiveToolBudget
    st.effectiveTokenBudget = snap.effectiveTokenBudget
    st.adapterMode = snap.adapterMode
    st.needBaseResolve = true
    st.basePoolVersion = -1
    rt.callCounts = new Map(snap.callCounts.map(([name, count]) => [name, count]))
    rt.restoredFromDisk = true
    this.metrics.inc('session_restored_total')
    try {
      this.auditLog.push({
        kind: 'session_restored',
        actor: 'system',
        detail: { steps: snap.steps, active: snap.activeSet.length },
      })
    } catch {
      // 审计失败不影响恢复
    }
  }

  /** v1.10：冷启动预热/面板桥等待存储加载完成（幂等，不抛错）；v1.28：同时等待持久化热启用加载完成。 */
  async ready(): Promise<void> {
    await this.init()
    await this.initPersistence()
  }

  protected track<T>(task: Promise<T>): Promise<T> {
    this.pendingTasks.add(task)
    const remove = (): void => {
      this.pendingTasks.delete(task)
    }
    task.then(remove, remove)
    return task
  }
}
