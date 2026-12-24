import type {
  AuditEvent,
  AuditExportResult,
  AuditQuery,
  AuditQueryResult,
  BlockCode,
  DiagnosticsError,
  DiagnosticsSnapshot,
  GatewayStatus,
  GatewayToolsResult,
  GatewayToolActivationItem,
  GatewayToolSearchItem,
  HostWorkspaceSyncInfo,
  ManualResult,
  PoolEntry,
  PoolPluginInfo,
  PoolPluginsEnvelope,
  ToolExplain,
  ToolGatewayService,
  ToolManifest,
  WorkspaceDetail,
  WorkspacePatch,
  WorkspaceResolved,
  WorkspaceResult,
  WorkspaceSummary,
} from '../contracts.js'
import { API_VERSION } from '../contracts.js'
import { isOpenAdmission, normalizeConfig, type Config } from '../config.js'
import { estimateTokens, fingerprint as computeFingerprint } from '../cache/fingerprint.js'
import type {
  HostCapabilities,
  HookHandlers,
  HostAdapter,
  ToolsScopeFace,
} from '../host/adapter.js'
import type { EventSubscribe } from '../host/adapter.js'
import { buildDenyList, HostAdapter as DefaultAdapter } from '../host/adapter.js'
import type { HostWorkspaceSource } from '../host/workspace-source.js'
import {
  emptyHostPluginCatalog,
  sanitizeHostPluginCatalog,
  type HostPluginCatalog,
} from '../host/plugin-catalog.js'
import { AuditLog } from '../metrics/audit.js'
import { Metrics } from '../metrics/metrics.js'
import { StepBuffer } from '../metrics/steps.js'
import { GatewayLogger, type LogSink } from '../shared/logger.js'
import { redactText, safeToken } from '../shared/redact.js'
import type {
  Decision,
  PoolSnapshot,
  SessionState,
  StepContext,
  ToolRecord,
} from '../model/types.js'
import { buildKeywords, PoolRegistry, type HostToolDef } from '../pool/pool.js'
import { resolveBase } from '../policy/base.js'
import { computeEffectiveBudget } from '../policy/budget.js'
import { decideStep } from '../policy/decide.js'
import { normalizeText, termHit } from '../policy/keywords.js'
import {
  isAutoUnlockEligible,
  isGovernedUnmanaged,
  isManualOnly,
  isProgressive,
} from '../pool/derive.js'
import { TOOL_NAME_RE, toolNameTokens } from '../shared/tool-name.js'
import { SessionStore, type SessionEntry } from '../session/session.js'
import {
  SESSION_MAX_CALL_COUNTS,
  SESSION_MAX_PROMOTED,
  effectiveSessionDeniedLimit,
} from '../shared/limits.js'
import { StateStore, isValidSessionSnapshot, sessionToSnapshot } from '../storage/state-store.js'
import { sha256Hex } from '../cache/sha256.js'
import { cmpStr, dedupe } from '../util/text.js'
import { WorkspaceManager, type ResolvedWorkspace } from '../workspace/manager.js'
import { hashKey, sessionHash } from '../workspace/usage.js'
import { mergeDeferredWorkspaceView } from '../workspace/view.js'
import type { WorkspaceView } from '../workspace/types.js'

const VERSION = '1.29.0'
const HINT_CAP = 16
const PROBE_BASE_MS = 60_000
const PROBE_MAX_MS = 600_000
const NON_DENIABLE = new Set(['run_code'])

export interface AgentLike {
  id?: string
  sessionId?: string
  session?: { id?: string; header?: { cwd?: string | null } }
  ctx?: { tools?: ToolsScopeFace; get?: (name: string, strict?: boolean) => unknown }
  options?: Record<string, unknown>
  [key: string]: unknown
}

export interface GatewayCoreOptions {
  config?: unknown
  now?: () => number
  env?: NodeJS.ProcessEnv
  homeDir?: string
  adapter?: HostAdapter
  toolsSource?: () => HostToolDef[]
  capabilities?: HostCapabilities
  onAudit?: (event: AuditEvent) => void
  /** 宿主事件订阅（Cordis ctx.on），用于挂载 `tools/pre-execute` 瀑布兜底。 */
  hostOn?: EventSubscribe
  /** 配置热更新回调（面板 PUT /config 后由桥调用）。 */
  applyConfig?: (next: Config) => void
  /** v1.16：跨官方 configEditor 热重载延续的初始配置修订号（默认 1，单测与单实例不变）。 */
  initialConfigRevision?: number
  /** v1.17：DSH 宿主工作区只读来源（workspaceRegistry.list）。 */
  hostWorkspaces?: HostWorkspaceSource
  /** v1.22：解析活跃 Agent 的 Agent Preset id（index.ts 注入 composedPreset/presetForSession）。 */
  resolvePresetId?: (agent: AgentLike) => string | null
  /** v1.25：本地状态持久化目录（缺省不启用持久化；index.ts 传入 <DSH_HOME>/tool-gateway 或配置目录）。 */
  stateDir?: string
  /** v1.26：dispose 总预算（默认 4000ms，低于宿主 10s 优雅退出窗口；超时后停止等待并继续/放行）。 */
  disposeBudgetMs?: number
  /** v1.27：宿主日志 sink（info/warn/error/debug 可选，缺失时仅内部环形缓冲可见）。 */
  logSink?: LogSink
  /** v1.27：外部注入的 GatewayLogger（测试或宿主复用同一 logger）。 */
  logger?: GatewayLogger
}

/** v1.26：在限定时间内等待 promise 收敛；超时返回 timeout，不抛错且清理定时器。 */
function settleWithin(promise: Promise<unknown>, ms: number): Promise<'settled' | 'timeout'> {
  if (!(ms > 0)) return Promise.resolve('timeout')
  return new Promise((resolve) => {
    let done = false
    const timer = setTimeout(() => {
      if (done) return
      done = true
      resolve('timeout')
    }, ms)
    if (typeof (timer as { unref?: () => void }).unref === 'function')
      (timer as unknown as { unref: () => void }).unref()
    const finish = (): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve('settled')
    }
    promise.then(finish, finish)
  })
}

/** 纯 JSON 深拷贝：配置只读输出用（无 undefined / 无循环）。 */
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function agentKeyOf(agent: AgentLike | undefined): string {
  const id = agent?.sessionId ?? agent?.session?.id ?? agent?.id ?? agent?.session?.header?.cwd
  return typeof id === 'string' && id.length > 0 ? id : 'unknown'
}

/** v1.13：从 session/event 的 session 对象提取稳定 id（session.id 为 branded string）。 */
export function sessionIdOf(session: unknown): string | null {
  if (typeof session === 'string' && session.length > 0) return session
  if (session && typeof session === 'object') {
    const id = (session as { id?: unknown }).id
    if (typeof id === 'string' && id.length > 0) return id
  }
  return null
}

/** 从宿主 pre-step 载荷提取幂等键：优先 stepKey，其次真实宿主的 turn:step。 */
export function deriveStepKey(payload?: Record<string, unknown>): string | null {
  if (!payload) return null
  if (typeof payload.stepKey === 'string' && payload.stepKey.length > 0)
    return payload.stepKey.slice(0, 64)
  const turn = payload.turn
  const step = payload.step
  const ok = (v: unknown): v is string | number =>
    (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string'
  if (ok(turn) && ok(step)) return `${String(turn)}:${String(step)}`.slice(0, 64)
  return null
}

/** 从 UserMessage 列表提取纯文本（只取文本块；忽略工具参数值）。 */
export function extractMessageText(messages: unknown): { texts: string[]; truncated: boolean } {
  const out: string[] = []
  let truncated = false
  const push = (s: string): void => {
    if (s.length === 0) return
    if (out.length >= 4 || out.join('').length > 6000) {
      truncated = true
      return
    }
    out.push(s.slice(0, 4000))
  }
  const textOf = (m: unknown): string => {
    if (typeof m === 'string') return m
    if (typeof m !== 'object' || m === null) return ''
    const rec = m as Record<string, unknown>
    const content = rec.content ?? rec.text ?? rec.value
    if (typeof content === 'string') return content
    if (Array.isArray(content)) {
      return content
        .map((b) => {
          if (typeof b === 'string') return b
          if (typeof b === 'object' && b !== null) {
            const br = b as Record<string, unknown>
            if (br.type === 'text' && typeof br.text === 'string') return br.text
            if (typeof br.text === 'string' && br.type === undefined) return br.text
          }
          return ''
        })
        .filter((s) => s.length > 0)
        .join('\n')
    }
    return ''
  }
  if (Array.isArray(messages)) {
    for (const m of messages) {
      if (out.length >= 4) {
        truncated = true
        break
      }
      const t = textOf(m).trim()
      if (t) push(t)
    }
  } else if (typeof messages === 'string') {
    push(messages.trim())
  }
  return { texts: out, truncated }
}

const DEFAULT_CAPS: HostCapabilities = {
  restrict: false,
  guard: false,
  preExecute: false,
  toolsChange: false,
  preStep: false,
  getAll: false,
  schemas: false,
  rootRead: false,
  deferLoading: false,
  tokenCounter: false,
  webServer: false,
  workingDirectory: false,
}

/**
 * 网关核心编排：事件驱动、策略纯函数、宿主适配、审计与指标、工作空间策略。
 * 不依赖 Cordis 运行时（index.ts 负责事件接入），可脱离宿主在测试中驱动。
 */
export class GatewayCore implements ToolGatewayService {
  readonly apiVersion = API_VERSION
  private cfg: Config
  readonly auditLog: AuditLog
  readonly metrics = new Metrics()
  /** v1.27：统一结构化日志（级别/脱敏/限流/环形缓冲）。 */
  readonly log: GatewayLogger
  /** v1.27：步骤摘要环形缓冲与 churn 告警（GW-FR-011）。 */
  readonly stepBuffer: StepBuffer
  private readonly errors = new Map<string, DiagnosticsError>()
  readonly pool: PoolRegistry
  readonly sessions: SessionStore
  readonly workspace: WorkspaceManager
  private readonly adapter: HostAdapter
  private readonly now: () => number
  private readonly toolsSource?: () => HostToolDef[]
  /** v1.22：宿主各 Agent Preset 作用域直接可见的工具名（由异步采集刷新）。 */
  private hostPresetTools: Record<string, string[]> = {}
  private hostRootTools = new Set<string>()
  private readonly resolvePresetId?: (agent: AgentLike) => string | null
  /** v1.8：deferLoading 为观测能力位，观察到宿主工具声明后置 true。 */
  private capabilities: HostCapabilities
  private readonly deferredSeen = new Set<string>()
  private readonly guidanceUnreadableSeen = new Set<string>()
  private readonly hostOn?: EventSubscribe
  private readonly agentRefs = new Map<string, AgentLike>()
  private readonly lastDecisions = new Map<string, Decision>()
  private readonly views = new Map<string, WorkspaceView>()
  /** v1.19：宿主已安装插件目录（由 index.ts 从 pluginInventory/bundles/loader 动态采集）。 */
  private hostPluginCatalog: HostPluginCatalog = emptyHostPluginCatalog()
  private configRevision = 1
  private poolVersionChecked = -1
  /** v1.13：未观测到 tools/change 时的每步快照轮询兜底（GW-FR-001 / 12 A1，50 ms 节流）。 */
  private toolsChangeSeen = false
  private toolsPollAt: number | null = null
  private usageCounter = 0
  private inited: Promise<void> | null = null
  private cfgApplyHook?: (next: Config) => void
  private readonly configUpdatedHooks: Array<(next: Config, prev: Config) => void> = []
  private adapterDegraded = false
  private degradedReason: string | undefined
  private nextProbeAt = 0
  private probeAttempt = 0
  /** v1.10：生命周期静默门禁 —— dispose 后拒绝新任务，并等待在途任务/写盘收敛。 */
  private disposed = false
  private disposePromise: Promise<void> | null = null
  private readonly pendingTasks = new Set<Promise<unknown>>()
  /** v1.25：状态持久化存储（stateDir 缺省时为 null，所有写盘路径自动降级为纯内存）。 */
  private readonly stateStore: StateStore | null
  /** v1.28：持久化存储实际完成加载尝试（成功或降级失败）；禁用态保持 false，支持运行期热启用后加载。 */
  private persistenceLoaded = false
  private persistenceLoading: Promise<void> | null = null
  private stateStoreDegraded: 'none' | 'backup' | 'reset' = 'none'
  private readonly disposeBudgetMs: number
  private poolCacheTimer: ReturnType<typeof setTimeout> | null = null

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
  }

  init(): Promise<void> {
    if (!this.inited) {
      this.inited = (async () => {
        await this.initPersistence()
        await this.workspace.init()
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
  private initPersistence(): Promise<void> {
    if (!this.stateStore) return Promise.resolve()
    if (!this.cfg.persistence.enabled) return Promise.resolve()
    if (this.persistenceLoaded) return Promise.resolve()
    if (this.persistenceLoading) return this.persistenceLoading
    this.persistenceLoading = this.loadPersistence().finally(() => {
      this.persistenceLoading = null
    })
    return this.persistenceLoading
  }

  private async loadPersistence(): Promise<void> {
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
  private scheduleStatePersist(): void {
    if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return
    this.stateStore.touch()
  }

  /** v1.25：池元数据/token 缓存变化 → 更新状态存储并防抖落盘。 */
  private schedulePoolCachePersist(): void {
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

  private persistSessionEntry(entry: SessionEntry): void {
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
  private restoreSessionIfPossible(entry: SessionEntry): void {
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

  private track<T>(task: Promise<T>): Promise<T> {
    this.pendingTasks.add(task)
    const remove = (): void => {
      this.pendingTasks.delete(task)
    }
    task.then(remove, remove)
    return task
  }

  config(): Config {
    return this.cfg
  }

  configRevisionNumber(): number {
    return this.configRevision
  }

  /** 启动/热更新配置（内部：已校验）。 */
  applyNormalizedConfig(next: Config, revision: number): void {
    const workspaceChanged = JSON.stringify(this.cfg.workspace) !== JSON.stringify(next.workspace)
    const modeChanged = this.effectiveModeOf(this.cfg) !== this.effectiveModeOf(next)
    const prevPersistence = this.cfg.persistence
    this.cfg = next
    this.configRevision = revision
    this.pool.setConfig(next)
    this.onConfigApplied(workspaceChanged, modeChanged)
    this.syncPersistenceConfig(prevPersistence)
  }

  /**
   * v1.28：持久化配置热切换闭环。
   * - 禁用态 → 启用：异步加载磁盘状态（已存在的活跃会话以内存为准，不回盖）；
   * - 启用 → 禁用：先把已累积的脏状态尽力落盘一次，再停止后续写盘；
   * - cacheEnabled / auditEnabled 热开启：从已加载状态生效，避免必须重启。
   */
  private syncPersistenceConfig(prev: Config['persistence']): void {
    if (this.disposed) return
    const next = this.cfg.persistence
    if (next.enabled && !this.persistenceLoaded && !this.persistenceLoading) {
      void this.track(this.initPersistence())
      return
    }
    if (!next.enabled && prev.enabled && this.persistenceLoaded && this.stateStore) {
      void this.track(
        this.stateStore.flush().catch((err: unknown) => {
          this.metrics.inc('state_flush_failed_total')
          this.recordError('state_flush', err)
        }),
      )
      return
    }
    if (!next.enabled || !this.persistenceLoaded || !this.stateStore) return
    if (next.cacheEnabled && !prev.cacheEnabled) {
      const cache = this.stateStore.getPoolCache()
      if (cache) this.pool.loadCache(cache)
    }
    if (next.auditEnabled && !prev.auditEnabled) {
      // 热开启审计落盘：合并内存审计与加载时的磁盘审计，避免任一方向相互覆盖。
      try {
        const restored = this.auditLog.restore([
          ...this.auditLog.allEvents(),
          ...this.stateStore.getAudit(),
        ])
        if (restored > 0) this.metrics.inc('audit_restored_total', undefined, restored)
      } catch (err) {
        this.recordError('audit_restore', err)
      }
    }
  }

  /** v1.9：dispatch-proxy 尚未实现（v2.0 路线），执行层明确回退为 scope-restrict，避免状态与实际不一致。 */
  private effectiveModeOf(cfg: Config): 'scope-restrict' | 'observe-only' {
    return cfg.mode === 'observe-only' ? 'observe-only' : 'scope-restrict'
  }

  effectiveMode(): 'scope-restrict' | 'observe-only' {
    return this.effectiveModeOf(this.cfg)
  }

  /** 面板 PUT /config：合并→校验→应用；返回错误路径列表（失败不改动）。 */
  patchConfig(patch: unknown): {
    ok: boolean
    errors: string[]
    config?: Config
    warnings?: string[]
  } {
    const prevStoreDir = this.cfg.workspace.storeDir
    const prevConfig = this.cfg
    const res = normalizeConfig(patch, this.cfg)
    if (!res.ok) return { ok: false, errors: res.errors }
    this.configRevision += 1
    this.applyNormalizedConfig(res.config, this.configRevision)
    this.auditLog.push({
      kind: 'config_updated',
      actor: 'user',
      detail: { revision: this.configRevision },
    })
    const warnings: string[] = []
    if (prevStoreDir !== res.config.workspace.storeDir) {
      warnings.push('WORKSPACE_STORE_DIR_RESTART_REQUIRED')
      this.auditLog.push({
        kind: 'config_restart_required',
        actor: 'system',
        detail: { field: 'workspace.storeDir' },
      })
    }
    try {
      this.cfgApplyHook?.(res.config)
    } catch {
      this.metrics.inc('config_apply_hook_failed_total')
    }
    const hooks = this.configUpdatedHooks.slice()
    for (const hook of hooks) {
      try {
        hook(res.config, prevConfig)
      } catch {
        this.metrics.inc('config_apply_hook_failed_total')
      }
    }
    return {
      ok: true,
      errors: [],
      config: res.config,
      ...(warnings.length > 0 ? { warnings } : {}),
    }
  }

  /** v1.9：订阅热更新后的配置（用于 statusToolEnabled 等需要动态注册/注销宿主能力的字段）。 */
  onConfigUpdated(fn: (next: Config, prev: Config) => void): () => void {
    this.configUpdatedHooks.push(fn)
    return () => {
      const i = this.configUpdatedHooks.indexOf(fn)
      if (i >= 0) this.configUpdatedHooks.splice(i, 1)
    }
  }

  // —— 插件可见：声明与可用性 ——

  declare(manifest: ToolManifest): () => void {
    const dispose = this.pool.declare(manifest)
    this.metrics.inc('manifest_declared_total')
    if (this.cfg.statusToolEnabled) this.refreshPoolFromTools()
    return dispose
  }

  reportAvailability(report: Parameters<PoolRegistry['reportAvailability']>[0]): () => void {
    return this.pool.reportAvailability(report)
  }

  reportAvailabilityBatch(
    reports: Parameters<PoolRegistry['reportAvailabilityBatch']>[0],
  ): () => void {
    return this.pool.reportAvailabilityBatch(reports)
  }

  /** v1.13：index.ts 收到 tools/change 时标记事件通道已生效，关闭每步轮询兜底。 */
  noteToolsChange(): void {
    this.toolsChangeSeen = true
  }

  /** 宿主无 tools/change 或事件尚未到达时，按 50 ms 节流在 pre-step 比对一次池快照。 */
  private pollPoolIfDue(): void {
    const now = this.now()
    if (this.toolsPollAt !== null && now - this.toolsPollAt < 50) return
    this.toolsPollAt = now
    this.metrics.inc('pool_poll_total')
    this.refreshPoolFromTools()
  }

  /**
   * v1.13：消费宿主 session/event(workspace-root/change) 提示位（GW-FR-023）。
   * 每步解析仍直接读取 workingDirectory/header.cwd 兜底；事件仅作下一步刷新标记与可观测计数。
   */
  onSessionEvent(session: unknown, event: unknown): void {
    if (this.disposed) return
    const ev = event as { type?: unknown } | null | undefined
    if (!ev || typeof ev !== 'object' || ev.type !== 'workspace-root/change') return
    this.metrics.inc('workspace_root_change_events_total')
    const sid = sessionIdOf(session)
    if (!sid) return
    let matched = false
    for (const entry of this.sessions.list()) {
      const agent = this.agentRefs.get(entry.agentId)
      if (entry.agentId !== sid && (!agent || agentKeyOf(agent) !== sid)) continue
      entry.runtime.workspaceRootPending = true
      matched = true
    }
    if (!matched) this.metrics.inc('workspace_root_change_unmatched_total')
  }

  /** 从宿主 tools.getAll() 拉取定义并重建池（异常保留旧快照）。 */
  refreshPoolFromTools(): PoolSnapshot {
    if (this.toolsSource) {
      try {
        const defs = this.toolsSource()
        this.pool.rebuild(defs)
        this.observeHostDefs(defs)
      } catch (err) {
        this.metrics.inc('pool_rebuild_failed_total')
        this.recordError('pool_rebuild', err, 'GW-E-201')
        this.auditLog.push({
          kind: 'pool_rebuild_failed',
          actor: 'system',
          reasonCode: 'GW-E-201',
          detail: { error: redactText(err, 60) },
        })
      }
    }
    this.sweepPending()
    this.poolVersionChecked = this.pool.current().version
    return this.pool.current()
  }

  /**
   * v1.17：应用异步采集合并后的完整工具定义（根 ∪ 预设作用域 ∪ 活跃 Agent）。
   * index.ts 在启动/tools/change/agent 生命周期事件后调用；核心内部同步路径仍走 toolsSource 缓存。
   */
  applyToolDefs(defs: readonly HostToolDef[]): PoolSnapshot {
    if (this.disposed) return this.pool.current()
    try {
      this.pool.rebuild(defs)
      this.observeHostDefs(defs)
    } catch (err) {
      this.metrics.inc('pool_rebuild_failed_total')
      this.recordError('pool_rebuild', err, 'GW-E-201')
      this.auditLog.push({
        kind: 'pool_rebuild_failed',
        actor: 'system',
        reasonCode: 'GW-E-201',
        detail: { error: redactText(err, 60) },
      })
    }
    this.sweepPending()
    this.poolVersionChecked = this.pool.current().version
    return this.pool.current()
  }

  /** v1.20：同步网关内部工具名（如 gateway_tools/gateway_status），始终优先常驻。 */
  setInternalTools(names: readonly string[]): void {
    if (this.disposed) return
    this.pool.setInternalTools(names)
  }

  /**
   * v1.22：更新宿主 Agent Preset → 作用域工具名映射（由 index.ts 异步采集后调用）。
   * 仅保留合法 presets id / 工具名并限制数量；映射变化时让会话在下一步按新作用域重算基础集。
   */
  setHostPresetTools(
    map: Record<string, readonly string[]> | null | undefined,
    rootTools?: readonly string[] | null,
  ): void {
    if (this.disposed) return
    const next: Record<string, string[]> = {}
    if (map && typeof map === 'object') {
      for (const id of Object.keys(map).slice(0, 64)) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) continue
        const raw = map[id]
        if (!Array.isArray(raw)) continue
        next[id] = dedupe(
          raw.filter((n): n is string => typeof n === 'string' && TOOL_NAME_RE.test(n)),
        ).slice(0, 512)
      }
    }
    const nextRoot = new Set(
      Array.isArray(rootTools)
        ? rootTools
            .filter((n): n is string => typeof n === 'string' && TOOL_NAME_RE.test(n))
            .slice(0, 512)
        : [],
    )
    const sameRoot =
      nextRoot.size === this.hostRootTools.size &&
      [...nextRoot].every((n) => this.hostRootTools.has(n))
    const prevPresetTools = this.hostPresetTools
    if (JSON.stringify(next) === JSON.stringify(prevPresetTools) && sameRoot) return
    this.hostPresetTools = next
    this.hostRootTools = nextRoot
    if (!this.cfg.presetAwareEnabled) return
    for (const entry of this.sessions.list()) {
      const id = entry.runtime.presetId
      const nextTools = id !== null ? next[id] : undefined
      const presetChanged =
        id !== null &&
        nextTools !== undefined &&
        JSON.stringify(nextTools) !== JSON.stringify(prevPresetTools[id])
      const universeChanged = !sameRoot && entry.runtime.universeKnown
      if (!presetChanged && !universeChanged) continue
      entry.state.needBaseResolve = true
      // v1.29：预设官方工具集是首步最小常驻集的一部分；映射在 agent/created 预置之后才到达时，
      // 必须在首个 pre-step 前撤旧约束并按新预设工具集重预置，避免首请求缺省预设工具（如 pwsh → NOT_ACTIVE）。
      if (!presetChanged || entry.state.steps > 0) continue
      const rt = entry.runtime
      if (rt.presetScopeNames !== null) for (const n of nextTools ?? []) rt.presetScopeNames.add(n)
      const agent = this.agentRefs.get(entry.agentId)
      if (!agent) continue
      if (
        this.cfg.unmanagedPolicy === 'pass-through' ||
        this.effectiveMode() === 'observe-only' ||
        !this.capabilities.restrict ||
        this.adapterDegraded
      )
        continue
      if (rt.restrictionActive) this.disposeAdapter(rt)
      this.primeSessionRestriction(entry, agent)
      if (rt.restrictionActive) this.metrics.inc('preset_toolset_reprime_total')
    }
  }

  /** v1.22：宿主是否具备预设感知条件（注入了 preset 解析器或已有预设作用域映射）。 */
  private presetAwareActive(): boolean {
    return (
      this.cfg.presetAwareEnabled &&
      (this.resolvePresetId !== undefined || Object.keys(this.hostPresetTools).length > 0)
    )
  }

  /**
   * v1.29：会话 Agent Preset 包含的官方工具集（最小常驻集锚点）。
   * - 优先取宿主采集的预设映射 `hostPresetTools[presetId]`（acquireScope 隔离作用域的工具名，已校验/去重/限长）；
   *   v1.29 修订：真实宿主 `acquireScope(presetId)` 的作用域会同时返回根级插件工具（第三方/社区插件、网关内部入口
   *   等，见 A/B 沙箱实测），因此必须剔除内部入口与根作用域 `hostRootTools`，只保留预设自身包含的官方工具集；
   * - 映射缺失但根作用域已知时，用「首次 restrict 前快照 − 根作用域 − 宿主豁免 − 内部入口」近似预设专属工具；
   * - 根作用域尚未采集（hostRootTools 为空）时保守返回空，避免把根级第三方插件工具误并入最小常驻集；
   *   随后 `setHostPresetTools` 会为首步前会话触发重预置补全。
   */
  private presetToolsetFor(entry: SessionEntry): string[] {
    if (!this.presetAwareActive()) return []
    const rt = entry.runtime
    const internal = new Set(this.pool.current().internalNames)
    const mapped = rt.presetId ? this.hostPresetTools[rt.presetId] : undefined
    if (mapped !== undefined) {
      return dedupe(mapped.filter((n) => !internal.has(n) && !this.hostRootTools.has(n)))
    }
    if (this.hostRootTools.size > 0 && rt.universeKnown && rt.presetScopeNames !== null) {
      const out: string[] = []
      for (const n of rt.presetScopeNames) {
        if (internal.has(n) || this.hostRootTools.has(n) || rt.hostExemptNames.has(n)) continue
        out.push(n)
      }
      return dedupe(out)
    }
    return []
  }

  /** v1.29：当前配置下是否启用「预设官方工具集作为最小常驻集」（open 准入 + progressive + 开关开启）。 */
  private presetToolsetBaseActive(): boolean {
    return (
      this.cfg.presetToolsetBaseEnabled !== false &&
      this.cfg.presetAwareEnabled &&
      isProgressive(this.cfg) &&
      isOpenAdmission(this.cfg)
    )
  }

  /** v1.22：解析并更新会话预设 id；返回是否发生变化。 */
  private refreshSessionPreset(entry: SessionEntry, agent: AgentLike): boolean {
    if (!this.resolvePresetId) return false
    let id: string | null = null
    try {
      id = this.resolvePresetId(agent)
    } catch {
      id = null
    }
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) return false
    if (entry.runtime.presetId === id) return false
    // DSH 在会话启动后锁定预设；已启动会话仅补全空值，不中途切换工作集。
    if (entry.state.steps > 0 && entry.runtime.presetId !== null) return false
    entry.runtime.presetId = id
    entry.state.needBaseResolve = true
    return true
  }

  /** v1.23：进入 PTC 直通状态（只记一次指标与审计，幂等）。 */
  private markPtcBypass(entry: SessionEntry): void {
    if (entry.runtime.ptcBypass) return
    entry.runtime.ptcBypass = true
    this.metrics.inc('preset_ptc_bypass_total')
    this.auditLog.push({
      kind: 'preset_ptc_bypass',
      actor: 'policy',
      detail: { preset: entry.runtime.presetId ?? '' },
    })
  }

  /** v1.22：记录首次 restrict 前 Agent 真实可见工具（预设感知工作集锚点）。 */
  private captureSessionUniverse(entry: SessionEntry, names: readonly string[]): void {
    if (!this.presetAwareActive()) return
    const rt = entry.runtime
    if (!rt.universeKnown || rt.presetScopeNames === null) {
      rt.presetScopeNames = new Set(names)
      rt.universeKnown = true
      // 首次捕获后再判定一次 PTC 投影（agent/created 在无 restrict 预置场景下也能及时标记直通）。
      if (this.isPtcProjection(entry)) this.markPtcBypass(entry)
    } else {
      for (const n of names) rt.presetScopeNames.add(n)
    }
  }

  /**
   * v1.23：判定会话是否为 PTC 投影（预设专属工具仅 `run_code` 程序入口）。
   * 只统计预设专属工具（排除内部入口、根作用域与宿主豁免工具），避免真实宿主同时存在的
   * `team_task_*` 根工具导致投影误判；优先使用宿主采集的预设映射，缺失时回退到预快照。
   */
  private isPtcProjection(entry: SessionEntry): boolean {
    // 关闭预设感知但会话已进入 PTC 直通时保持直通，避免热切配置误裁剪 run_code。
    if (!this.presetAwareActive()) return entry.runtime.ptcBypass
    const rt = entry.runtime
    const pool = this.pool.current()
    const internal = new Set(pool.internalNames)
    const excluded = (n: string): boolean => internal.has(n) || this.hostRootTools.has(n)
    const mapped = rt.presetId ? this.hostPresetTools[rt.presetId] : undefined
    let candidates: string[]
    if (mapped !== undefined && mapped.length > 0) {
      candidates = mapped.filter((n) => !excluded(n))
    } else if (rt.universeKnown && rt.presetScopeNames !== null) {
      candidates = [...rt.presetScopeNames].filter(
        (n) => !excluded(n) && !rt.hostExemptNames.has(n),
      )
    } else {
      return rt.ptcBypass
    }
    return candidates.length > 0 && candidates.every((n) => n === 'run_code')
  }

  /**
   * v1.22：计算会话预设真实作用域（供 resolveBase / 发现过滤 / 状态投影）。
   * 返回 null 表示不做预设过滤：
   * - 功能未启用或宿主未提供预设信息；
   * - PTC 投影（见 isPtcProjection；v1.23 起同时进入直通模式，不施加 restrict/guard）。
   * 返回空集合表示预设确实没有任何用户工具（如未配置搜索的 chat），内部入口仍由 resolveBase 保留。
   */
  private sessionUniverseFor(entry: SessionEntry): ReadonlySet<string> | null {
    if (!this.presetAwareActive()) return null
    const rt = entry.runtime
    const presetNames = rt.presetId ? this.hostPresetTools[rt.presetId] : undefined
    if ((!rt.universeKnown || rt.presetScopeNames === null) && !presetNames) return null
    if (this.isPtcProjection(entry)) return null
    const pool = this.pool.current()
    const internal = new Set(pool.internalNames)
    const set = new Set<string>(rt.presetScopeNames ?? [])
    if (presetNames) for (const n of presetNames) set.add(n)
    for (const n of this.hostRootTools) set.add(n)
    for (const n of rt.hostExemptNames) set.add(n)
    for (const n of internal) set.add(n)
    return set
  }

  /** v1.22：工具是否在本会话预设作用域内（无作用域过滤时恒为真）。 */
  private isInSessionUniverse(entry: SessionEntry, name: string): boolean {
    const universe = this.sessionUniverseFor(entry)
    if (universe === null) return true
    if (universe.has(name)) return true
    return this.pool.current().internalNames.includes(name)
  }

  /**
   * v1.22：宿主 `agent-preset/selected` 事件回调（会话在首次启动前切换/确认预设）。
   * 首步前若已按旧预设预置 restrict，则撤销后按新预设的全量可见工具重新捕获并预置。
   */
  onAgentPresetSelected(sessionId: string, presetId: string): void {
    if (this.disposed || !this.cfg.enabled) return
    if (typeof presetId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(presetId)) return
    const entry =
      this.sessions.get(sessionId) ??
      this.sessions.list().find((e) => e.index === sessionId || e.agentId === sessionId)
    if (!entry || entry.runtime.presetId === presetId) return
    if (entry.state.steps > 0 && entry.runtime.presetId !== null) return
    this.metrics.inc('preset_selected_total')
    const rt = entry.runtime
    if (entry.state.steps === 0) {
      const agent = this.agentRefs.get(entry.agentId)
      if (rt.restrictionActive) {
        this.disposeAdapter(rt)
        rt.restrictionActive = false
        rt.appliedDenyKey = null
        rt.appliedUniverseKey = null
      }
      rt.presetId = presetId
      rt.observedHostNames = null
      rt.hostExemptNames.clear()
      rt.seenHostNames.clear()
      rt.presetScopeNames = null
      rt.universeKnown = false
      rt.ptcBypass = false
      rt.callCounts.clear()
      rt.verifyPending = null
      entry.state.baseSet = []
      entry.state.activeSet = new Set()
      entry.state.promotedTools = new Set()
      entry.state.deactivated = new Set()
      entry.state.manualActivated = new Set()
      entry.state.feedbackActivated = new Set()
      entry.state.effectiveToolBudget = 0
      entry.state.effectiveTokenBudget = 0
      entry.state.overBudget = false
      entry.state.needBaseResolve = true
      entry.state.basePoolVersion = -1
      if (agent) {
        const pre = this.readHostVisibleNames(agent)
        if (pre) {
          rt.observedHostNames = new Set(pre)
          for (const n of pre) rt.seenHostNames.add(n)
          this.captureSessionUniverse(entry, pre)
        }
        this.primeSessionRestriction(entry, agent)
      }
    } else {
      rt.presetId = presetId
      entry.state.needBaseResolve = true
    }
  }

  /**
   * v1.20：宿主工具全集变化后（tools/change / 异步作用域采集完成），对已施加 restrict 的活跃会话
   * 立即重施约束。避免新注册工具在下一步前处于 deny 名单之外而泄漏可见；universeKey 去重防事件回环。
   */
  onHostToolsChanged(): void {
    if (this.disposed || !this.cfg.enabled) return
    if (this.effectiveMode() === 'observe-only' || this.adapterDegraded) return
    for (const entry of this.sessions.list()) {
      const rt = entry.runtime
      if (rt.ptcBypass) continue
      const agent = this.agentRefs.get(entry.agentId)
      if (!agent) continue
      if (!rt.restrictionActive) {
        // v1.24：恢复/重挂载会话在首个 pre-step 前尚无约束时，宿主工具变化即同步预置最小约束
        if (isOpenAdmission(this.cfg) && entry.state.steps === 0 && !rt.restrictionActive)
          this.primeSessionRestriction(entry, agent)
        continue
      }
      const key = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames)
      if (rt.appliedUniverseKey === key) continue
      const view = this.views.get(entry.agentId) ?? null
      try {
        const ok = this.applyVisibility(entry, agent, view)
        if (ok) this.metrics.inc('restrict_reapplied_total')
      } catch {
        this.metrics.inc('restrict_reapply_failed_total')
      }
    }
  }

  /** v1.20：观测宿主定义中的 guidance 可读性与 deferLoading（首见记指标，不改变策略）。 */
  private observeHostDefs(defs: readonly HostToolDef[]): void {
    for (const d of defs) {
      if (!d || typeof d.name !== 'string') continue
      if (d.deferLoading === true && !this.deferredSeen.has(d.name)) {
        this.deferredSeen.add(d.name)
        this.metrics.inc('defer_loading_observed')
      }
      if (d.guidanceUnreadable === true && !this.guidanceUnreadableSeen.has(d.name)) {
        this.guidanceUnreadableSeen.add(d.name)
        this.metrics.inc('guidance_unmeasured_total')
      }
    }
    if (this.deferredSeen.size > 0) this.capabilities.deferLoading = true
  }

  private sweepPending(): void {
    const removed = this.pool.sweepPending()
    if (removed > 0) this.metrics.inc('manifest_pending_expired_total', undefined, removed)
  }

  // —— 宿主事件接入（index.ts 调用） ——

  onPreStep(agent: AgentLike, payload?: Record<string, unknown>): Promise<void> {
    if (this.disposed) return Promise.resolve()
    return this.track(this.runPreStep(agent, payload))
  }

  private async runPreStep(agent: AgentLike, payload?: Record<string, unknown>): Promise<void> {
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
        sessionId: entry.index,
        previousKey: entry.runtime.boundKey,
      })
    } catch {
      ws = this.workspace.resolveFact(null, 'none', {
        sessionId: entry.index,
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
  private refreshHostExemptNames(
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
  private primeSessionRestriction(entry: SessionEntry, agent: AgentLike): void {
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
          sessionId: entry.index,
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

  private async runAgentDisposed(agent: AgentLike): Promise<void> {
    const key = agentKeyOf(agent)
    const entry = this.sessions.get(key)
    if (!entry) return
    const boundKey = entry.runtime.boundKey
    this.cleanupEntry(entry, 'disposed')
    this.agentRefs.delete(key)
    if (boundKey) {
      this.workspace.releaseSession(entry.index)
      try {
        const outcome = await this.workspace.evaluateAutoPull(boundKey, entry.index)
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

  private disposeAdapter(rt: SessionEntry['runtime']): void {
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
  private restoreAllRestrictions(): void {
    for (const entry of this.sessions.list()) {
      this.disposeAdapter(entry.runtime)
      entry.runtime.adapterMode = 'observe-only'
      entry.state.adapterMode = 'observe-only'
    }
  }

  private scheduleDegradedProbe(): void {
    this.nextProbeAt = this.now() + PROBE_BASE_MS
  }

  /** 进入适配降级：切换 observe-only、释放既有约束、安排半开探测（60 s 起，倍增至 10 min）。 */
  private enterDegraded(reason: string, detail: string, code: string = 'GW-E-201'): void {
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

  private cleanupEntry(entry: SessionEntry, reason: 'disposed' | 'evicted'): void {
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
        this.workspace.releaseSession(entry.index)
      } catch {
        // ignore
      }
    }
    this.metrics.inc('session_cleaned_total', { reason })
  }

  private attachAgent(entry: SessionEntry, agent: AgentLike): void {
    const rt = entry.runtime
    if (rt.hookDisposers.length > 0) return
    const scopeTools = agent.ctx?.tools
    if (!scopeTools) return
    const agentId = entry.agentId
    const handlers: HookHandlers = {
      onHiddenCall: (name, _a) => this.hiddenCallVerdict(agentId, name),
      onVisibleCall: (name) => this.visibleCall(agentId, name),
    }
    rt.hookDisposers = this.adapter.installHooks(scopeTools, handlers, {
      guardEnabled: this.cfg.guardEnabled,
      hostOn: this.hostOn,
    })
  }

  private hiddenCallVerdict(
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
    const rec = pool.byName.get(name)
    const passThrough = this.cfg.unmanagedPolicy === 'pass-through'
    // v1.24：在已施加 restrict 的会话中，guard 前刷新宿主实际可见但网关未纳入的工具，
    // 将其纳入 hostExemptNames/sessionUniverse，避免 cua_run_code 等 own/include 工具被误判作用域外。
    if (entry.runtime.restrictionActive) {
      const agent = this.agentRefs.get(agentId)
      if (agent)
        this.refreshHostExemptNames(entry, agent, this.visibleSetOf(state, view, pool), pool.names)
    }

    // v1.23：PTC 投影会话直通，但显式用户禁用与工作空间策略仍需尊重。
    if (entry.runtime.ptcBypass) {
      let bypassCode: BlockCode | null = null
      if (state.denied.has(name)) bypassCode = 'USER_DENIED'
      else if (custom && view && view.denied.has(name)) bypassCode = 'WORKSPACE_DENIED'
      else if (custom && view && !view.allowed.has(name)) bypassCode = 'WORKSPACE_SCOPE_BLOCKED'
      if (bypassCode === null) return { allow: true }
      this.metrics.inc('hidden_calls_blocked_total', { code: bypassCode })
      this.auditLog.push({
        kind: 'hidden_call_blocked',
        actor: 'guard',
        tool: name,
        reasonCode: bypassCode,
        workspace: view?.index ?? undefined,
      })
      return {
        allow: false,
        code: bypassCode,
        reason: `工具「${name}」被用户或工作空间策略禁止（${bypassCode}）。`,
      }
    }

    // 放行：活跃；observe-only（内部入口工具需先尊重用户/工作空间禁止与可用性）
    if (state.activeSet.has(name)) return { allow: true }
    if (this.effectiveMode() === 'observe-only') return { allow: true }

    let code: BlockCode
    // 原因优先级严格遵循 03 §3.1：NOT_REGISTERED → UNAVAILABLE → USER_DENIED → WORKSPACE_DENIED → SCOPE → SUSPENDED → UNMANAGED → MANUAL_ONLY → NOT_ACTIVE
    if (rec && rec.registered) {
      if (rec.availability !== null && !rec.availability.available) code = 'UNAVAILABLE'
      else if (state.denied.has(name)) code = 'USER_DENIED'
      else if (custom && view && view.denied.has(name)) code = 'WORKSPACE_DENIED'
      else if (custom && view && !view.allowed.has(name)) code = 'WORKSPACE_SCOPE_BLOCKED'
      else if (!this.isInSessionUniverse(entry, name)) code = 'PRESET_SCOPE_BLOCKED'
      else if (pool.internalNames.includes(name)) return { allow: true }
      else if (passThrough && rec.manifestStatus !== 'managed') return { allow: true }
      else if (
        this.cfg.unmanagedPolicy !== 'deny' &&
        entry.runtime.hostExemptNames.has(name) &&
        !isManualOnly(rec, this.cfg)
      )
        return { allow: true }
      else if (state.suspended.has(name)) code = 'SUSPENDED'
      else if (this.cfg.unmanagedPolicy === 'deny' && rec.manifestStatus !== 'managed')
        code = 'UNMANAGED'
      else if (isManualOnly(rec, this.cfg)) code = 'MANUAL_ONLY'
      else code = 'NOT_ACTIVE'
    } else {
      // 未注册或池溢出被忽略：pass-through 下按未纳管放行，但手动/工作空间禁止与范围仍生效
      if (state.denied.has(name)) code = 'USER_DENIED'
      else if (custom && view && view.denied.has(name)) code = 'WORKSPACE_DENIED'
      else if (custom && view && !view.allowed.has(name)) code = 'WORKSPACE_SCOPE_BLOCKED'
      else if (!this.isInSessionUniverse(entry, name)) code = 'PRESET_SCOPE_BLOCKED'
      else if (pool.internalNames.includes(name)) return { allow: true }
      else if (passThrough && !rec) return { allow: true }
      // 宿主 own/include 工具即使不在池快照中也由 DSH 直接向模型广告且不受 restrict 隐藏；
      // progressive 下放行以免告警可见工具无法调用，deny 策略仍按未纳管阻断。
      else if (this.cfg.unmanagedPolicy !== 'deny' && entry.runtime.hostExemptNames.has(name))
        return { allow: true }
      else if (state.suspended.has(name)) code = 'SUSPENDED'
      else code = 'NOT_REGISTERED'
    }
    // 反馈队列只收「纳管、可用、非 suspended、非 manual、非用户/工作空间禁止、非范围外」的候选（12 表 feedbackQueue；防队列污染）
    const enqueueable =
      code === 'NOT_ACTIVE' &&
      rec !== undefined &&
      isGovernedUnmanaged(rec, this.cfg) &&
      isAutoUnlockEligible(rec, this.cfg) &&
      !state.suspended.has(name) &&
      this.cfg.autoUnlock
    const queued =
      enqueueable &&
      !state.feedbackQueue.includes(name) &&
      state.feedbackQueue.length < Math.max(64, pool.names.length)
    if (queued) state.feedbackQueue.push(name)
    this.metrics.inc('hidden_calls_blocked_total', { code })
    this.auditLog.push({
      kind: 'hidden_call_blocked',
      actor: 'guard',
      tool: name,
      reasonCode: code,
      workspace: view?.index ?? undefined,
    })
    const tail =
      queued || (enqueueable && state.feedbackQueue.includes(name))
        ? '已记录为解锁候选；如为禁止项请调整工作空间策略。'
        : '未加入自动解锁候选；如为禁止项请调整工作空间策略，或手动解锁。'
    return {
      allow: false,
      code,
      reason: `工具「${name}」当前不在本会话可见工具集中（${code}）。${tail}`,
    }
  }

  private visibleCall(agentId: string, name: string): void {
    const entry = this.sessions.get(agentId)
    if (!entry || !this.cfg.enabled) return
    if (name === 'gateway_status' || name === 'gateway_tools') return
    this.recordCallFrequency(entry, name)
    // 按工作空间桶统计（GW-FR-026）；会话只落不可逆哈希，避免跨空间污染自动拉取
    const boundKey = entry.runtime.boundKey
    if (boundKey) {
      this.workspace.usage.recordUsage(hashKey(boundKey), sessionHash(agentId), name, this.now())
    }
    this.metrics.inc('tool_calls_total')
    this.usageCounter += 1
    if (this.usageCounter % 20 === 0) {
      const flushing = this.flushUsage()
      void this.track(flushing)
    }
  }

  /**
   * v1.22：会话级工具调用频率计数与动态晋升。
   * - 计数表容量 128，按插入序淘汰最旧键；单工具计数封顶 1e6；
   * - 达 promoteAfterCalls 时，把作用域内、已注册、非 manual-only、非基础集常驻的工具加入
   *   `promotedTools` 并置 `needBaseResolve=true`，下一步 resolveBase 将其并入基础集（若配额未满）；
   * - 晋升后仍受用户/工作空间禁止、可用性与工作空间 scope 约束；只影响本会话，不写回配置。
   */
  private recordCallFrequency(entry: SessionEntry, name: string): void {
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
    if (prev === 0 && counts.size >= SESSION_MAX_CALL_COUNTS) {
      const oldest = counts.keys().next().value as string | undefined
      if (oldest !== undefined) counts.delete(oldest)
    }
    const next = Math.min(1_000_000, prev + 1)
    counts.set(name, next)
    if (next < this.cfg.promoteAfterCalls) return
    const promoted = entry.state.promotedTools
    if (promoted.has(name) || entry.state.baseSet.includes(name)) return
    if (promoted.size >= SESSION_MAX_PROMOTED) {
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

  private visibleSetOf(
    state: SessionState,
    view: WorkspaceView | null,
    pool: PoolSnapshot,
  ): Set<string> {
    const visible = new Set<string>()
    for (const n of state.activeSet) visible.add(n)
    const custom = view !== null && view.mode === 'custom'
    // v1.20：网关内部入口工具（gateway_tools/gateway_status）优先常驻，不依赖 activeSet 预解析；
    // 即使池快照尚未包含自身注册工具也保持可见，避免注册与首个 pre-step 之间被 restrict 误隐藏。
    for (const n of pool.internalNames) {
      const rec = pool.byName.get(n)
      if (rec && rec.availability !== null && !rec.availability.available) continue
      if (custom && view && (view.denied.has(n) || !view.allowed.has(n))) continue
      if (state.denied.has(n)) continue
      visible.add(n)
    }
    if (this.cfg.unmanagedPolicy === 'pass-through') {
      for (const rec of pool.all) {
        if (rec.manifestStatus === 'managed' || !rec.registered) continue
        if (rec.availability !== null && !rec.availability.available) continue
        if (custom && view && (view.denied.has(rec.name) || !view.allowed.has(rec.name))) continue
        if (state.denied.has(rec.name)) continue
        visible.add(rec.name)
      }
    }
    const overflowSet = new Set(pool.overflowNames)
    const overflowVisible = new Set<string>()
    if (this.cfg.unmanagedPolicy === 'pass-through') {
      // v1.8：池溢出被忽略的工具在 pass-through 下按未纳管放行（hiddenCallVerdict 允许），可见集须一致
      // v1.12：与 activeSet 解耦；被缩容淘汰但仍留在旧 activeSet 中的溢出工具不得绕过禁止/范围过滤
      for (const n of overflowSet) {
        if (state.denied.has(n)) continue
        if (custom && view && (view.denied.has(n) || !view.allowed.has(n))) continue
        overflowVisible.add(n)
        visible.add(n)
      }
    }
    // 未注册但活跃的（避免残留）：仅保留池中存在且可用的（溢出工具/内部入口按上面规则单独处理）
    for (const n of visible) {
      if (overflowSet.has(n)) {
        if (!overflowVisible.has(n)) visible.delete(n)
        continue
      }
      if (pool.internalNames.includes(n)) continue
      const rec = pool.byName.get(n)
      if (!rec || !rec.registered) visible.delete(n)
    }
    return visible
  }

  private hostUniverseKey(
    agent?: AgentLike,
    exempt?: ReadonlySet<string>,
    extraSeen?: ReadonlySet<string>,
  ): string {
    const pool = this.pool.current()
    let sourceNames: string[] = []
    try {
      sourceNames = this.toolsSource?.().map((d) => d.name) ?? []
    } catch {
      // 宿主工具枚举失败时退回池快照
    }
    let scopeNames: string[] = []
    if (agent) {
      // v1.21：host-exempt（own/include）工具不受 restrict 约束，其异步出现/消失不应改变全集键，
      // 否则会触发“重施 restrict → 宿主 tools/change → 重施”回环，导致宿主可见集抖动。
      scopeNames = this.readHostVisibleNames(agent) ?? []
    }
    const extraNames = extraSeen ? [...extraSeen] : []
    return dedupe([
      ...pool.names,
      ...pool.overflowNames,
      ...sourceNames,
      ...scopeNames,
      ...extraNames,
    ])
      .filter((n) => !exempt?.has(n))
      .sort(cmpStr)
      .join('\u0000')
  }

  private denyKeyOf(visible: ReadonlySet<string>, allNames: readonly string[]): string {
    return buildDenyList(visible, allNames).sort(cmpStr).join('\u0000')
  }

  private computeVisible(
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
    // v1.21：补入活跃 Agent 作用域工具（如预设或 CUA 动态注册、尚未进入池快照的 web_fetch/cua_run_code）。
    // 否则 deny 名单缺项会让 progressive/deny 的隐藏集出现可见性泄漏；pass-through 需同步放行未纳管项。
    const agent = this.agentRefs.get(entry.agentId)
    const scopeNames = agent ? (this.readHostVisibleNames(agent) ?? []) : []
    if (entry.runtime.universeKnown && entry.runtime.presetScopeNames !== null) {
      for (const n of scopeNames) entry.runtime.presetScopeNames.add(n)
    }
    for (const n of scopeNames) entry.runtime.seenHostNames.add(n)
    const allNames = dedupe([
      ...pool.names,
      ...pool.overflowNames,
      ...sourceNames,
      ...scopeNames,
      ...entry.runtime.seenHostNames,
    ])
    for (const n of allNames) entry.runtime.seenHostNames.add(n)
    if (this.cfg.unmanagedPolicy === 'pass-through') {
      for (const n of scopeNames) {
        if (pool.internalNames.includes(n)) continue
        if (entry.state.denied.has(n)) continue
        if (view?.denied.has(n)) continue
        if (view?.mode === 'custom' && !view.allowed.has(n)) continue
        const rec = pool.byName.get(n)
        if (rec && rec.manifestStatus === 'managed') continue
        if (rec && rec.availability !== null && !rec.availability.available) continue
        if (pool.overflowNames.includes(n)) continue
        visible.add(n)
      }
    }
    return { visible, allNames }
  }

  private readHostVisibleNames(agent: AgentLike): string[] | null {
    try {
      const tools = agent.ctx?.tools
      if (!tools || typeof tools.getAll !== 'function') return null
      const list = tools.getAll()
      if (!Array.isArray(list)) return null
      const names: string[] = []
      for (const item of list) {
        if (typeof item === 'string') names.push(item)
        else if (typeof item === 'object' && item !== null) {
          const n = (item as { name?: unknown }).name
          if (typeof n === 'string') names.push(n)
        }
      }
      return names
    } catch {
      return null
    }
  }

  /** E-03：校验上一步 restrict 效果；不匹配先重试一次，再次不匹配进入降级并等待半开探测。 */
  private verifyAppliedSet(agent: AgentLike, entry: SessionEntry): void {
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

  private degradeProbeFailed(entry: SessionEntry): void {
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
  private tryProbeDegraded(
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

  private applyVisibility(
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

  private readWorkspaceFact(agent: AgentLike): {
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

  private onWorkspaceCommitted(evt: {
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

  private entryOrError(agentId: string | undefined): {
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

  private reapplyAfterManual(entry: SessionEntry): void {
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
    const decision: Decision = {
      nextState: {
        activeSet: new Set(entry.state.activeSet),
        denied: new Set(entry.state.denied),
        suspended: new Set(entry.state.suspended),
      },
      changed: true,
      nextFingerprint: fp,
      diff: { added: [], removed: [] },
      reasons: [],
      blocked: [],
      candidateCount: 0,
      candidates: [],
      tokenEstimate: 0,
      manualOnly: [],
      warnings: [],
    }
    this.lastDecisions.set(entry.agentId, decision)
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
    const rec = pool.byName.get(toolName)
    const view = this.views.get(agentId) ?? null
    const state = entry.state
    const decision = this.lastDecisions.get(agentId)
    const cand = decision?.candidates.find((c) => c.name === toolName)
    const inPool = rec !== undefined && rec.registered
    const managed = rec?.manifestStatus === 'managed'
    const inferred = inPool && !managed && isProgressive(this.cfg)
    const baseCandidate =
      resolveBase(pool, this.cfg, {
        universe: this.sessionUniverseFor(entry),
        promoted: [...state.promotedTools],
        excluded: state.deactivated,
        presetTools: this.presetToolsetFor(entry),
      }).baseSet.includes(toolName) ||
      state.promotedTools.has(toolName) ||
      this.cfg.baseTools.includes(toolName) ||
      rec?.manifest?.hints?.baseCandidate === true
    let stateLabel: ToolExplain['state']
    if (inPool && state.activeSet.has(toolName)) stateLabel = 'active'
    else if (inPool && state.suspended.has(toolName)) stateLabel = 'suspended'
    else if ((view?.denied.has(toolName) ?? false) || state.denied.has(toolName))
      stateLabel = 'denied'
    else if (inPool) stateLabel = 'absent'
    else stateLabel = 'unknown'
    const explain: ToolExplain = {
      tool: toolName,
      inPool,
      managed,
      baseCandidate,
      ...(inferred ? { inferred: true } : {}),
      state: stateLabel,
      nextStepHint: '',
    }
    if (cand) {
      explain.unlock = {
        triggerRank: cand.triggerRank,
        score: cand.score,
        signals: cand.signals.map((s) => ({ kind: s.kind, weight: s.weight })),
      }
      if (cand.blockedReason)
        explain.blocked = {
          code: cand.blockedReason,
          hint: `该工具当前不可解锁：${cand.blockedReason}`,
        }
    }
    const blocked = decision?.blocked.find((b) => b.name === toolName)
    if (blocked && !explain.blocked)
      explain.blocked = { code: blocked.code, hint: `最近一步被阻断：${blocked.code}` }
    if (view && view.mode === 'custom') {
      if (view.denied.has(toolName))
        explain.blocked = {
          code: 'WORKSPACE_DENIED',
          hint: '工作空间策略禁止（denied > scope > pinned）',
        }
      else if (!view.allowed.has(toolName))
        explain.blocked = { code: 'WORKSPACE_SCOPE_BLOCKED', hint: '不在工作空间 scope 允许范围内' }
    }
    if (stateLabel === 'active') explain.nextStepHint = '已激活，可直接调用。'
    else if (stateLabel === 'denied')
      explain.nextStepHint = '已被禁止：需在工作空间策略或手动解除禁止后才可用。'
    else if (stateLabel === 'suspended')
      explain.nextStepHint = '因暂不可用挂起，恢复后下一步自动回归。'
    else if (inPool) {
      const recNow = rec!
      if (this.cfg.unmanagedPolicy === 'deny' && !managed)
        explain.nextStepHint = '未纳管工具（deny 策略）：不会自动解锁，可在面板手动解锁。'
      else if (this.cfg.unmanagedPolicy === 'pass-through' && !managed)
        explain.nextStepHint = '未纳管工具（pass-through 策略）：保持可见，不参与自动筛选。'
      else if (isManualOnly(recNow, this.cfg))
        explain.nextStepHint = '仅手动解锁：请在面板解锁，或使用 gateway_tools 查询禁用以外的工具。'
      else if (!managed)
        explain.nextStepHint =
          '动态托管：可经 gateway_tools 搜索并激活，或消息命中推断标签/关键词后自动解锁。'
      else explain.nextStepHint = '下一步若消息命中标签/关键词将自动解锁，或在面板手动解锁。'
    } else explain.nextStepHint = '工具不在工具池（未注册或已卸载）。'
    return explain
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

  private sanitizeDiscoverText(raw: string, max: number): string {
    let cleaned = ''
    for (let i = 0; i < raw.length; i++) {
      const code = raw.charCodeAt(i)
      cleaned += code <= 0x1f || code === 0x7f ? ' ' : raw[i]
    }
    return cleaned.replace(/\s+/g, ' ').trim().slice(0, max)
  }

  private expandQueryTerms(query: string): string[] {
    const q = normalizeText(query).slice(0, 240)
    const out = new Set<string>()
    for (const token of q.split(/\s+/)) {
      if (token.length >= 2 && token.length <= 32) out.add(token)
    }
    for (const [tagRaw, words] of Object.entries(this.cfg.synonyms)) {
      const tag = tagRaw.toLowerCase()
      const terms = [tag, ...words.map((w) => normalizeText(String(w)))]
      const hit = terms.some((t) => {
        if (!t) return false
        if (t.length === 1 && /^[\u3400-\u9fff]$/.test(t)) return q.includes(t)
        return t.length >= 2 && termHit(q, t)
      })
      if (!hit) continue
      out.add(tag)
      for (const t of terms) if (t.length >= 2) out.add(t)
    }
    return [...out].slice(0, 64)
  }

  /** v1.20：会话级可发现性过滤——已用户/工作空间禁止或范围外的工具不出现在发现结果中，避免诱导无效激活。 */
  private isDiscoverableInSession(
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

  private searchGatewayTools(
    entry: SessionEntry | undefined,
    query: string,
    limit: number,
  ): { items: GatewayToolSearchItem[]; matched: number } {
    const pool = this.pool.current()
    const view = entry ? (this.views.get(entry.agentId) ?? null) : null
    const visible = entry ? this.visibleSetOf(entry.state, view, pool) : new Set<string>()
    const q = normalizeText(query).slice(0, 240)
    const qTokens = q.split(/\s+/).filter((t) => t.length >= 2 && t.length <= 32)
    const expanded = new Set(this.expandQueryTerms(query))
    const rows: Array<{ item: GatewayToolSearchItem; score: number }> = []
    for (const rec of pool.all) {
      if (!rec.registered || pool.internalNames.includes(rec.name)) continue
      if (rec.availability !== null && !rec.availability.available) continue
      if (!this.isDiscoverableInSession(rec, entry, view)) continue
      const nameLower = rec.name.toLowerCase()
      const tokens = toolNameTokens(rec.name)
      const desc = normalizeText(rec.description.slice(0, 4000))
      let score = 0
      if (q === nameLower || termHit(q, nameLower)) score += 12
      else {
        const tokenHits = tokens.filter((t) => t.length >= 3 && expanded.has(t))
        score += Math.min(8, tokenHits.length * 4)
      }
      const tagHits: string[] = []
      for (const tag of rec.tags) {
        const tagLower = tag.toLowerCase()
        const terms = [tagLower, ...(this.cfg.synonyms[tagLower] ?? []).map(normalizeText)]
        if (expanded.has(tagLower) || terms.some((t) => t.length >= 2 && termHit(q, t)))
          tagHits.push(tagLower)
      }
      score += Math.min(9, tagHits.length * 3)
      const kwHits = rec.keywords.filter(
        (k) => !tokens.includes(k) && (expanded.has(k) || termHit(q, k)),
      )
      score += Math.min(6, kwHits.length * 1.5)
      for (const t of qTokens) {
        if (t.length >= 2 && termHit(desc, t)) score += 1
      }
      if (score <= 0) continue
      const manual = isManualOnly(rec, this.cfg)
      rows.push({
        score,
        item: {
          name: rec.name,
          pluginId: rec.pluginId,
          description: this.sanitizeDiscoverText(rec.description, 180),
          tags: [...rec.tags],
          active: visible.has(rec.name),
          available: true,
          manual,
        },
      })
    }
    rows.sort((a, b) => b.score - a.score || cmpStr(a.item.name, b.item.name))
    return { items: rows.slice(0, limit).map((r) => r.item), matched: rows.length }
  }

  /**
   * v1.20：gateway_tools 的执行入口（search/list/activate/status）。
   * 失败以值返回（不抛出）；严格校验参数键；激活遵守 manual/denied/scope/suspended/预算约束。
   */
  handleGatewayTools(agentId: string | undefined, rawArgs: unknown): GatewayToolsResult {
    if (this.disposed) {
      return {
        ok: false,
        action: 'invalid',
        error: { code: 'GATEWAY_DISPOSED', message: 'gateway is disposed' },
      }
    }
    if (!this.cfg.enabled) {
      return {
        ok: false,
        action: 'invalid',
        error: { code: 'GATEWAY_DISABLED', message: 'gateway is disabled' },
      }
    }
    try {
      return this.runGatewayTools(agentId, rawArgs)
    } catch {
      // 防御性闭环：工具执行绝不以异常形式穿透宿主
      return {
        ok: false,
        action: 'invalid',
        error: { code: 'INTERNAL_ERROR', message: 'gateway_tools failed' },
      }
    }
  }

  private runGatewayTools(agentId: string | undefined, rawArgs: unknown): GatewayToolsResult {
    const invalid = (message: string): GatewayToolsResult => ({
      ok: false,
      action: 'invalid',
      error: { code: 'INVALID_ARGS', message },
    })
    if (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))
      return invalid('arguments must be an object')
    const args = rawArgs as Record<string, unknown>
    const allowedKeys = new Set(['action', 'query', 'tools', 'limit'])
    for (const key of Object.keys(args)) {
      if (!allowedKeys.has(key)) return invalid(`unknown argument: ${key}`)
    }
    const action = args.action
    if (
      typeof action !== 'string' ||
      !['search', 'activate', 'deactivate', 'list', 'status'].includes(action)
    )
      return invalid('action must be one of search, activate, deactivate, list, status')
    const entry = agentId ? this.sessions.get(agentId) : undefined
    const pool = this.pool.current()
    if (
      entry?.runtime.ptcBypass &&
      rawArgs &&
      typeof rawArgs === 'object' &&
      !Array.isArray(rawArgs)
    ) {
      if ((rawArgs as { action?: unknown }).action === 'activate') {
        return {
          ok: false,
          action: 'activate',
          error: {
            code: 'PTC_BYPASS',
            message:
              'PTC projection session is passed through by the host; activation is not required.',
          },
        }
      }
    }

    const parseLimit = (raw: unknown, fallback: number, max: number): number | null => {
      if (raw === undefined) return fallback
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 1) return null
      return Math.min(max, Math.floor(raw))
    }

    if (action === 'search') {
      if (
        typeof args.query !== 'string' ||
        args.query.trim().length === 0 ||
        args.query.length > 240
      )
        return invalid('query must be a non-empty string up to 240 characters')
      if (args.tools !== undefined) return invalid('tools is not allowed for search')
      const limit = parseLimit(args.limit, 8, 20)
      if (limit === null) return invalid('limit must be a positive number')
      const { items, matched } = this.searchGatewayTools(entry, args.query, limit)
      return {
        ok: true,
        action,
        policy: this.cfg.unmanagedPolicy,
        items,
        total: matched,
        ...(matched > items.length ? { truncated: true } : {}),
        note:
          matched === 0
            ? 'No matching tools. Try a shorter or more general query, or action=list.'
            : 'Use action=activate with tools=[names] to make selected tools visible.',
      }
    }

    if (action === 'list') {
      if (args.query !== undefined) return invalid('query is not allowed for list')
      if (args.tools !== undefined) return invalid('tools is not allowed for list')
      const limit = parseLimit(args.limit, 20, 50)
      if (limit === null) return invalid('limit must be a positive number')
      const view = entry ? (this.views.get(entry.agentId) ?? null) : null
      const visible = entry ? this.visibleSetOf(entry.state, view, pool) : new Set<string>()
      const eligible = pool.all
        .filter(
          (rec) =>
            rec.registered &&
            !pool.internalNames.includes(rec.name) &&
            (rec.availability === null || rec.availability.available) &&
            this.isDiscoverableInSession(rec, entry, view),
        )
        .sort((a, b) => cmpStr(a.pluginId ?? '~', b.pluginId ?? '~') || cmpStr(a.name, b.name))
      const items: GatewayToolSearchItem[] = eligible.slice(0, limit).map((rec) => ({
        name: rec.name,
        pluginId: rec.pluginId,
        description: this.sanitizeDiscoverText(rec.description, 120),
        tags: [...rec.tags],
        active: visible.has(rec.name),
        available: true,
        manual: isManualOnly(rec, this.cfg),
      }))
      return {
        ok: true,
        action,
        policy: this.cfg.unmanagedPolicy,
        items,
        total: eligible.length,
        ...(eligible.length > items.length ? { truncated: true } : {}),
      }
    }

    if (action === 'status') {
      if (args.query !== undefined || args.tools !== undefined || args.limit !== undefined)
        return invalid('status accepts no additional arguments')
      const visible = entry
        ? this.visibleSetOf(entry.state, this.views.get(entry.agentId) ?? null, pool)
        : new Set<string>()
      const discoverableTotal = entry
        ? pool.all.filter(
            (rec) =>
              rec.registered &&
              !pool.internalNames.includes(rec.name) &&
              this.isInSessionUniverse(entry, rec.name),
          ).length
        : pool.all.filter((rec) => rec.registered && !pool.internalNames.includes(rec.name)).length
      const hostExemptNames = entry
        ? [...entry.runtime.hostExemptNames].filter((n) => !visible.has(n))
        : []
      const modelVisibleCount = new Set([...visible, ...hostExemptNames]).size
      return {
        ok: true,
        action,
        policy: this.cfg.unmanagedPolicy,
        total: discoverableTotal,
        activeCount: entry ? entry.state.activeSet.size : 0,
        visibleCount: visible.size,
        modelVisibleCount,
        hostExemptVisibleCount: hostExemptNames.length,
        note: 'gateway_tools can search, activate and deactivate host tools on demand.',
      }
    }

    const openAdmission = isOpenAdmission(this.cfg)
    const validateTools = (): string[] | GatewayToolsResult => {
      if (args.query !== undefined || args.limit !== undefined)
        return invalid(`${action} only accepts action and tools`)
      if (!Array.isArray(args.tools) || args.tools.length < 1)
        return invalid('tools must be a non-empty array of tool names')
      const names: string[] = []
      const seen = new Set<string>()
      for (const item of args.tools) {
        if (typeof item !== 'string' || !TOOL_NAME_RE.test(item))
          return invalid(`each tool name must match ${TOOL_NAME_RE.source}`)
        if (!seen.has(item)) {
          seen.add(item)
          names.push(item)
        }
      }
      return names
    }

    // activate / deactivate
    const parsedNames = validateTools()
    if (!Array.isArray(parsedNames)) return parsedNames
    const names = parsedNames
    if (!entry) {
      return {
        ok: false,
        action,
        policy: this.cfg.unmanagedPolicy,
        error: {
          code: 'SESSION_UNAVAILABLE',
          message: 'No active gateway session for this agent.',
        },
      }
    }
    const view = this.views.get(entry.agentId) ?? null
    const custom = view !== null && view.mode === 'custom'
    const state = entry.state
    if (action === 'deactivate') {
      const results: GatewayToolActivationItem[] = []
      const deactivatedTools: string[] = []
      for (const rawName of dedupe(names)) {
        let rec = pool.byName.get(rawName)
        if (!rec || !rec.registered) {
          const lower = rawName.toLowerCase()
          const matches = pool.all.filter((r) => r.registered && r.name.toLowerCase() === lower)
          if (matches.length === 1) rec = matches[0]
        }
        const name = rec?.name ?? rawName
        const fail = (code: GatewayToolActivationItem['code'], ok = false): void => {
          results.push({ name, ok, code })
        }
        if (
          pool.internalNames.includes(name) ||
          name === 'gateway_tools' ||
          name === 'gateway_status'
        ) {
          fail('INTERNAL_PROTECTED')
          continue
        }
        if ((!rec || !rec.registered) && !state.activeSet.has(name) && !state.suspended.has(name)) {
          fail('NOT_REGISTERED')
          continue
        }
        const wasActive = state.activeSet.has(name) || state.suspended.has(name)
        if (!wasActive) {
          fail('ALREADY_INACTIVE', true)
          continue
        }
        state.activeSet.delete(name)
        state.suspended.delete(name)
        state.promotedTools.delete(name)
        state.baseSet = state.baseSet.filter((n) => n !== name)
        state.feedbackQueue = state.feedbackQueue.filter((n) => n !== name)
        state.manualActivated?.delete(name)
        state.feedbackActivated?.delete(name)
        if (!state.deactivated) state.deactivated = new Set()
        state.deactivated.add(name)
        deactivatedTools.push(name)
        results.push({ name, ok: true, code: 'DEACTIVATED' })
      }
      if (deactivatedTools.length > 0) this.reapplyAfterManual(entry)
      const resultKind =
        deactivatedTools.length === results.length
          ? 'ok'
          : deactivatedTools.length > 0
            ? 'partial'
            : 'refused'
      this.metrics.inc('discovery_deactivate_total', { result: resultKind })
      this.auditLog.push({
        kind: 'discovery_deactivate',
        actor: 'policy',
        workspace: view?.index ?? undefined,
        detail: {
          requested: results.length,
          deactivated: deactivatedTools.length,
          refused: results.length - deactivatedTools.length,
          result: resultKind,
          ...(deactivatedTools.length > 0
            ? { tools: deactivatedTools.join(',').slice(0, 120) }
            : {}),
        },
      })
      return {
        ok: true,
        action,
        policy: this.cfg.unmanagedPolicy,
        results,
        activeCount: state.activeSet.size,
        note:
          deactivatedTools.length > 0
            ? 'Deactivated tools stay out of this session until explicitly activated again.'
            : 'No tools were deactivated; see per-tool codes.',
      }
    }
    const visible = this.visibleSetOf(state, view, pool)
    const results: GatewayToolActivationItem[] = []
    const activated: string[] = []
    const legacyBudget =
      !openAdmission &&
      state.steps > 0 &&
      state.effectiveToolBudget > 0 &&
      state.effectiveTokenBudget > 0
        ? { tools: state.effectiveToolBudget, tokens: state.effectiveTokenBudget }
        : !openAdmission
          ? computeEffectiveBudget({ cfg: this.cfg, pool, baseSet: state.baseSet, ptc: false })
          : null
    let tokensNow =
      legacyBudget === null
        ? 0
        : [...state.activeSet].reduce((sum, n) => sum + (pool.byName.get(n)?.tokens ?? 0), 0)
    for (const rawName of dedupe(names)) {
      let rec = pool.byName.get(rawName)
      if (!rec || !rec.registered) {
        const lower = rawName.toLowerCase()
        const matches = pool.all.filter((r) => r.registered && r.name.toLowerCase() === lower)
        if (matches.length === 1) rec = matches[0]
      }
      const name = rec?.name ?? rawName
      const fail = (code: GatewayToolActivationItem['code'], ok = false): void => {
        results.push({ name, ok, code })
      }
      if (!rec || !rec.registered) {
        fail('NOT_REGISTERED')
        continue
      }
      if (rec.availability !== null && !rec.availability.available) {
        fail('UNAVAILABLE')
        continue
      }
      if (state.denied.has(rec.name)) {
        fail('USER_DENIED')
        continue
      }
      if (custom && view && view.denied.has(rec.name)) {
        fail('WORKSPACE_DENIED')
        continue
      }
      if (custom && view && !view.allowed.has(rec.name)) {
        fail('WORKSPACE_SCOPE_BLOCKED')
        continue
      }
      if (visible.has(rec.name) || pool.internalNames.includes(rec.name)) {
        fail('ALREADY_ACTIVE', true)
        continue
      }
      if (!this.isInSessionUniverse(entry, rec.name)) {
        fail('PRESET_SCOPE_BLOCKED')
        continue
      }
      if (state.suspended.has(rec.name)) {
        fail('SUSPENDED')
        continue
      }
      if (!isGovernedUnmanaged(rec, this.cfg)) {
        fail('UNMANAGED')
        continue
      }
      if (isManualOnly(rec, this.cfg)) {
        fail('MANUAL_ONLY')
        continue
      }
      if (legacyBudget !== null) {
        if (state.activeSet.size >= legacyBudget.tools) {
          fail('BLOCKED_BY_MAX_ACTIVE')
          continue
        }
        if (tokensNow + (rec.tokens ?? 0) > legacyBudget.tokens) {
          fail('BLOCKED_BY_TOKEN_BUDGET')
          continue
        }
      }
      state.activeSet.add(rec.name)
      state.suspended.delete(rec.name)
      state.deactivated?.delete(rec.name)
      state.manualActivated?.add(rec.name)
      state.feedbackActivated?.delete(rec.name)
      state.feedbackQueue = state.feedbackQueue.filter((n) => n !== rec!.name)
      tokensNow += rec.tokens ?? 0
      activated.push(rec.name)
      results.push({ name: rec.name, ok: true, code: 'ACTIVATED' })
    }
    if (results.length > 0) {
      if (activated.length > 0) this.reapplyAfterManual(entry)
      const resultKind =
        activated.length === results.length ? 'ok' : activated.length > 0 ? 'partial' : 'refused'
      this.metrics.inc('discovery_activate_total', { result: resultKind })
      this.auditLog.push({
        kind: 'discovery_activate',
        actor: 'policy',
        workspace: view?.index ?? undefined,
        detail: {
          requested: results.length,
          activated: activated.length,
          refused: results.length - activated.length,
          result: resultKind,
          ...(activated.length > 0 ? { tools: activated.join(',').slice(0, 120) } : {}),
        },
      })
    }
    return {
      ok: true,
      action,
      policy: this.cfg.unmanagedPolicy,
      results,
      activeCount: state.activeSet.size,
      note:
        activated.length > 0
          ? 'Activated tools become visible on the next model step.'
          : 'No tools were activated; see per-tool codes.',
    }
  }

  status(agentId?: string): GatewayStatus {
    const pool = this.pool.current()
    const entries = this.sessions.list()
    const wsState = this.workspace.storeState()
    const configured = wsState.profiles.length
    const hostWs = this.workspace.hostStatus()
    const pluginGroups = new Set<string>()
    let hasUnowned = false
    for (const rec of pool.all) {
      if (typeof rec.pluginId === 'string' && rec.pluginId.length > 0)
        pluginGroups.add(rec.pluginId)
      else hasUnowned = true
    }
    const sessionEntry = agentId ? this.sessions.get(agentId) : undefined
    const sessionView = agentId ? this.views.get(agentId) : undefined
    const adapterDegradedActive =
      this.adapterDegraded && this.cfg.enabled && this.effectiveMode() !== 'observe-only'
    const wsDegraded = wsState.degraded !== 'none'
    const degradedReason = adapterDegradedActive
      ? (this.degradedReason ?? 'RESTRICT_FAILED')
      : wsDegraded
        ? `workspace_store_${wsState.degraded}`
        : undefined
    // v1.20：默认可见集投影（不含会话级解锁/禁止；用于面板总览展示预计 token 节省）
    const base = resolveBase(pool, this.cfg)
    const baseVisible = new Set(base.baseSet)
    for (const n of pool.internalNames) {
      const rec = pool.byName.get(n)
      if (rec && rec.registered && (rec.availability === null || rec.availability.available))
        baseVisible.add(n)
    }
    if (this.cfg.unmanagedPolicy === 'pass-through') {
      for (const rec of pool.all) {
        if (rec.manifestStatus !== 'managed' && rec.registered) baseVisible.add(rec.name)
      }
      for (const n of pool.overflowNames) baseVisible.add(n)
    }
    let baseTokens = 0
    for (const n of baseVisible) baseTokens += pool.byName.get(n)?.tokens ?? 0
    baseTokens = Math.min(pool.totalTokens, baseTokens)
    const estimatedTokenSaved = Math.max(0, pool.totalTokens - baseTokens)
    const status: GatewayStatus = {
      gateway: {
        version: VERSION,
        apiVersion: this.apiVersion,
        enabled: this.cfg.enabled,
        mode: this.cfg.mode,
        unmanagedPolicy: this.cfg.unmanagedPolicy,
        admissionPolicy: isOpenAdmission(this.cfg) ? 'open' : 'legacy-cap',
        effectiveMode: this.effectiveMode(),
        degraded: adapterDegradedActive || wsDegraded,
        ...(degradedReason ? { degradedReason } : {}),
        ...(adapterDegradedActive
          ? { degradedRetryInMs: Math.max(0, this.nextProbeAt - this.now()) }
          : {}),
        configRevision: this.configRevision,
        workspaces: {
          total: wsState.index.size,
          configured,
          degraded: wsState.degraded === 'none' ? null : wsState.degraded,
          hostSupported: hostWs.supported,
          hostSynced: hostWs.synced,
        },
        capabilities: { ...this.capabilities },
        persistence: {
          configured: this.stateStore !== null,
          enabled: Boolean(this.stateStore && this.cfg.persistence.enabled),
          loaded: this.persistenceLoaded,
          degraded: this.stateStoreDegraded,
          cacheEnabled: Boolean(this.cfg.persistence.cacheEnabled),
          auditEnabled: Boolean(this.cfg.persistence.auditEnabled),
          snapshots:
            this.stateStore && this.persistenceLoaded
              ? this.stateStore.loadResultInfo().sessions
              : 0,
          ...(this.stateStore
            ? (() => {
                const s = this.stateStore.stats()
                return {
                  writes: s.writes,
                  writeFailures: s.writeFailures,
                  coalesced: s.coalesced,
                  lastWriteMs: s.lastWriteMs,
                  bytes: s.bytes,
                }
              })()
            : {}),
        },
        errors: this.errorSummary(5),
      },
      pool: {
        total: pool.all.length,
        available: pool.available.length,
        managed: pool.managedCount,
        unmanaged: pool.unmanagedCount,
        pending: pool.pendingCount,
        overflow: pool.overflow,
        overflowNames: [...pool.overflowNames],
        capacity: pool.capacity ?? null,
        capacityExpanded: pool.capacityExpanded ?? false,
        ...(pool.cache ? { cache: { ...pool.cache } } : {}),
        tokenEstimateTotal: pool.totalTokens,
        baseTokenEstimate: baseTokens,
        estimatedTokenSaved,
        deferLoading: pool.deferLoadingCount,
        plugins: pluginGroups.size + (hasUnowned ? 1 : 0),
      },
      sessions: entries.map((e) => {
        const s: GatewayStatus['sessions'][number] = {
          index: e.index,
          startedAt: e.startedAt,
          steps: e.state.steps,
          activeCount: e.state.activeSet.size,
          ...(e.runtime.restoredFromDisk ? { restored: true } : {}),
        }
        const wi = e.runtime.boundIndex
        if (wi) s.workspaceIndex = wi
        return s
      }),
      session: null,
    }
    if (sessionEntry) {
      const st = sessionEntry.state
      const decision = this.lastDecisions.get(sessionEntry.agentId)
      const profile = sessionEntry.runtime.boundKey
        ? (wsState.profiles.find((p) => p.key === sessionEntry.runtime.boundKey) ?? null)
        : null
      const sortedActive = pool.names.filter((n) => st.activeSet.has(n))
      const tokenEstimate = sortedActive.reduce(
        (sum, n) => sum + (pool.byName.get(n)?.tokens ?? 0),
        0,
      )
      const ptcBypass = sessionEntry.runtime.ptcBypass
      const hint =
        ptcBypass || !decision
          ? []
          : decision.candidates
              .filter((c) => c.eligible && c.score >= this.cfg.autoUnlockThreshold)
              .slice(0, HINT_CAP)
              .map((c) => c.name)
      const visibleSet = this.visibleSetOf(st, sessionView ?? null, pool)
      let visibleTokens = 0
      for (const n of visibleSet) visibleTokens += pool.byName.get(n)?.tokens ?? 0
      visibleTokens = Math.min(pool.totalTokens, visibleTokens)
      const tokenSavedRatio =
        pool.totalTokens > 0
          ? Math.round(
              Math.max(0, Math.min(1, (pool.totalTokens - visibleTokens) / pool.totalTokens)) *
                10000,
            ) / 10000
          : 0
      const universe = this.sessionUniverseFor(sessionEntry)
      const presetToolCount =
        universe === null
          ? undefined
          : [...universe].filter((n) => !pool.internalNames.includes(n)).length
      // v1.29：预设官方工具集与最小常驻集观测（PTC 直通会话不适用）。
      const presetToolset = ptcBypass ? [] : this.presetToolsetFor(sessionEntry)
      const presetToolsetCount = presetToolset.length
      const presetToolsetBaseActive = !ptcBypass && this.presetToolsetBaseActive()
      const presetToolsetBaseCount =
        presetToolsetCount > 0 && presetToolsetBaseActive
          ? presetToolset.filter((n) => st.baseSet.includes(n) && st.activeSet.has(n)).length
          : 0
      const openAdmission = isOpenAdmission(this.cfg)
      const budget =
        ptcBypass || openAdmission
          ? { tools: 0, tokens: 0 }
          : st.effectiveToolBudget > 0 && st.effectiveTokenBudget > 0
            ? { tools: st.effectiveToolBudget, tokens: st.effectiveTokenBudget }
            : computeEffectiveBudget({ cfg: this.cfg, pool, baseSet: st.baseSet, ptc: false })
      const hostExemptRaw = sessionEntry.runtime.restrictionActive
        ? [...sessionEntry.runtime.hostExemptNames].filter((n) => !visibleSet.has(n)).sort(cmpStr)
        : []
      const hostExemptVisibleNames = hostExemptRaw.slice(0, 64)
      const modelVisibleCount = new Set([...visibleSet, ...hostExemptRaw]).size
      const manualSet = st.manualActivated ?? new Set<string>()
      const feedbackSet = st.feedbackActivated ?? new Set<string>()
      let sourceBase = 0
      let sourceManual = 0
      let sourceFeedback = 0
      for (const n of st.activeSet) {
        if (feedbackSet.has(n)) sourceFeedback += 1
        else if (manualSet.has(n)) sourceManual += 1
        else sourceBase += 1
      }
      const session: NonNullable<GatewayStatus['session']> = {
        index: sessionEntry.index,
        baseSet: [...st.baseSet],
        activeSet: sortedActive,
        suspended: [...st.suspended].sort(),
        denied: [...st.denied].sort(),
        promotedTools: [...st.promotedTools].sort(),
        budgetTools: budget.tools,
        budgetTokens: budget.tokens,
        budgetDynamic: !ptcBypass && !openAdmission && this.cfg.dynamicBudgetEnabled,
        admissionPolicy: openAdmission ? 'open' : 'legacy-cap',
        budgetEnforced: !openAdmission,
        ...(sessionEntry.runtime.presetId ? { presetId: sessionEntry.runtime.presetId } : {}),
        ...(presetToolCount !== undefined ? { presetToolCount } : {}),
        ...(presetToolsetCount > 0 ? { presetToolsetCount } : {}),
        ...(presetToolsetCount > 0 && presetToolsetBaseActive
          ? { presetToolsetApplied: true, presetToolsetBaseCount }
          : {}),
        ...(ptcBypass ? { ptcBypass: true } : {}),
        // v1.11：以最近一步按有效预算（含 PTC 放宽）算出的结果为准，避免视图名义预算造成状态口径冲突
        overBudget: openAdmission ? false : st.overBudget,
        fingerprint: st.appliedFingerprint ?? '',
        cacheHitStreak: st.cacheHitStreak,
        fingerprintChanges: st.fingerprintChanges,
        cooldownRemaining: st.cooldownRemaining,
        tokenEstimate,
        visibleCount: visibleSet.size,
        modelVisibleCount,
        hostExemptVisibleCount: hostExemptRaw.length,
        ...(hostExemptVisibleNames.length > 0 ? { hostExemptVisibleNames } : {}),
        activationSources: {
          base: sourceBase,
          manual: sourceManual,
          feedback: sourceFeedback,
        },
        visibleTokens,
        tokenSavedRatio,
        steps: st.steps,
        lastChange: st.lastChange
          ? {
              step: st.lastChange.step,
              reasons: st.lastChange.reasons,
              blocked: st.lastChange.blocked,
              at: st.lastChange.at,
            }
          : null,
      }
      if (st.workspaceKey !== null && st.pinnedSnapshot.length > 0)
        session.pinnedSnapshot = [...st.pinnedSnapshot]
      if (hint.length > 0) session.candidateHint = hint
      if (sessionView) {
        session.workspace = {
          index: sessionView.index ?? '',
          mode: sessionView.mode,
          source: sessionEntry.runtime.boundSource,
          pinnedCount: sessionView.pinnedEff.length,
          deniedCount: sessionView.denied.size,
          reconciledRevision: sessionEntry.runtime.snapshotFrozen ? st.workspaceRevision : null,
        }
      } else if (sessionEntry.runtime.boundSource !== 'none' || sessionEntry.runtime.boundIndex) {
        session.workspace = {
          index: sessionEntry.runtime.boundIndex ?? '',
          mode: profile?.mode ?? 'inherit',
          source: sessionEntry.runtime.boundSource,
          pinnedCount: st.pinnedSnapshot.length,
          deniedCount: profile?.denied.length ?? 0,
          reconciledRevision: sessionEntry.runtime.snapshotFrozen ? st.workspaceRevision : null,
        }
      }
      status.session = session
    }
    return status
  }

  /** 面板工具池列表（pool + 会话状态视图）。 */
  poolEntries(agentId?: string): PoolEntry[] {
    const pool = this.pool.current()
    const entry = agentId ? this.sessions.get(agentId) : undefined
    const view = agentId ? (this.views.get(agentId) ?? null) : null
    const wsDenied = (name: string): boolean =>
      view !== null && view.mode === 'custom' && view.denied.has(name)
    const baseSet = new Set(
      entry?.runtime.ptcBypass
        ? []
        : resolveBase(pool, this.cfg, {
            universe: entry ? this.sessionUniverseFor(entry) : null,
            promoted: entry ? [...entry.state.promotedTools] : [],
            excluded: entry?.state.deactivated,
            presetTools: entry ? this.presetToolsetFor(entry) : null,
          }).baseSet,
    )
    const progressive = isProgressive(this.cfg)
    return pool.all.map((rec) => {
      let stateLabel: PoolEntry['state']
      let deniedBy: PoolEntry['deniedBy']
      const manual = isManualOnly(rec, this.cfg)
      if (entry) {
        if (entry.state.activeSet.has(rec.name) || pool.internalNames.includes(rec.name))
          stateLabel = 'active'
        else if (entry.state.suspended.has(rec.name)) stateLabel = 'suspended'
        else if (wsDenied(rec.name)) {
          stateLabel = 'denied'
          deniedBy = 'workspace'
        } else if (entry.state.denied.has(rec.name)) {
          stateLabel = 'denied'
          deniedBy = 'user'
        } else if (manual) stateLabel = 'manual'
        else stateLabel = 'absent'
      } else {
        stateLabel = manual ? 'manual' : 'absent'
      }
      const item: PoolEntry = {
        name: rec.name,
        managed: rec.manifestStatus === 'managed',
        available: rec.availability === null || rec.availability.available,
        tokens: rec.tokens,
        tags: [...rec.tags],
        baseCandidate: baseSet.has(rec.name),
        state: stateLabel,
        pluginId: rec.pluginId,
      }
      if (rec.manifestStatus !== 'managed' && progressive) item.inferred = true
      if (deniedBy) item.deniedBy = deniedBy
      if (rec.availability?.reasonCode) item.reasonCode = rec.availability.reasonCode
      return item
    })
  }

  /**
   * v1.19：更新宿主插件目录快照（只读替换；不重置工具池或会话状态）。
   * index.ts 在初始化、tools/change 与插件清单变更事件后调用。
   */
  setHostPluginCatalog(catalog: HostPluginCatalog | null | undefined): void {
    if (this.disposed) return
    this.hostPluginCatalog = sanitizeHostPluginCatalog(catalog)
    // v1.24：官方来源标记来自动态插件目录（不维护静态工具/插件名单）
    const officialPlugins = new Set<string>()
    for (const record of this.hostPluginCatalog.plugins) {
      if (record.origin === 'official') {
        if (typeof record.pluginId === 'string' && record.pluginId.length > 0)
          officialPlugins.add(record.pluginId)
      }
    }
    this.pool.setOfficialPlugins(officialPlugins)
  }

  /** 面板工具池插件目录：宿主已安装插件元数据 + 当前工具池分组计数（v1.19）。 */
  poolPlugins(agentId?: string): PoolPluginsEnvelope {
    const entries = this.poolEntries(agentId)
    const counts = new Map<string, { total: number; available: number; managed: number }>()
    let unownedCount = 0
    for (const entry of entries) {
      if (typeof entry.pluginId !== 'string' || entry.pluginId.length === 0) {
        unownedCount += 1
        continue
      }
      const current = counts.get(entry.pluginId) ?? { total: 0, available: 0, managed: 0 }
      current.total += 1
      if (entry.available) current.available += 1
      if (entry.managed) current.managed += 1
      counts.set(entry.pluginId, current)
    }
    const catalog = this.hostPluginCatalog
    const byId = new Map<string, PoolPluginInfo>()
    for (const record of catalog.plugins) {
      const count = counts.get(record.pluginId)
      // 仅返回当前工具池有工具的插件，以及宿主已安装的第三方插件（即使暂未提供工具）。
      if (!count && !record.installed) continue
      const info: PoolPluginInfo = {
        pluginId: record.pluginId,
        title: record.title ?? { en: record.pluginId },
        enabled: record.enabled !== false,
        phase: record.phase ?? null,
        origin: record.origin ?? 'runtime',
        installed: record.installed === true,
        toolCount: count?.total ?? 0,
        availableCount: count?.available ?? 0,
        managedCount: count?.managed ?? 0,
      }
      if (record.description) info.description = record.description
      if (record.version) info.version = record.version
      if (record.icon) info.icon = record.icon
      if (Array.isArray(record.presets) && record.presets.length > 0)
        info.presets = record.presets.slice(0, 8)
      byId.set(record.pluginId, info)
    }
    for (const [pluginId, count] of counts) {
      if (byId.has(pluginId)) continue
      // 宿主未暴露插件清单或清单缺少该插件时的合成条目：保证分组/筛选仍可用。
      byId.set(pluginId, {
        pluginId,
        title: { en: pluginId },
        enabled: true,
        phase: null,
        origin: 'runtime',
        installed: false,
        toolCount: count.total,
        availableCount: count.available,
        managedCount: count.managed,
      })
    }
    const plugins = [...byId.values()].sort((a, b) =>
      a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0,
    )
    return {
      supported: catalog.supported === true,
      sources: catalog.sources.slice(),
      capturedAt: catalog.capturedAt,
      hostPluginTotal: catalog.totalHostPlugins,
      hostPluginActive: catalog.activeHostPlugins,
      hostPluginInstalled: catalog.installedHostPlugins,
      unownedCount,
      plugins,
    }
  }

  /** 会话短索引 → agentId（HTTP 桥内部用）。 */
  agentIdOfSessionIndex(index: string): string | null {
    return this.sessions.byIndex(index)?.agentId ?? null
  }

  /** 面板审计列表（最新在前；kind 前缀过滤）。 */
  auditEvents(limit = 100, kind?: string): AuditEvent[] {
    return this.auditLog.list(limit, kind)
  }

  /** v1.17：审计服务端查询（过滤/分页/统计/分面）。 */
  auditQuery(filter: AuditQuery = {}): AuditQueryResult {
    return this.auditLog.query(filter)
  }

  /** v1.17：审计导出（CSV/JSON，有界 + 公式注入防护）。 */
  auditExport(format: 'csv' | 'json', filter: AuditQuery = {}): AuditExportResult {
    return this.auditLog.exportAudit(format, filter)
  }

  /** 面板 GET /config：返回 revision 与生效配置的只读副本。 */
  getConfig(): { revision: number; config: Record<string, unknown> } {
    return {
      revision: this.configRevision,
      config: cloneJson(this.cfg as unknown as Record<string, unknown>),
    }
  }

  /**
   * 面板 PUT /config：If-Match 必须等于当前 revision（否则 GW-E-605）；
   * Schema 校验失败保留旧值并返回 GW-E-601；成功时 revision 递增。
   */
  updateConfig(
    patch: unknown,
    opts: { ifMatch: number },
  ): {
    ok: boolean
    code?: string
    errors?: string[]
    revision?: number
    config?: Record<string, unknown>
    warnings?: string[]
  } {
    if (!Number.isInteger(opts.ifMatch) || opts.ifMatch !== this.configRevision) {
      return { ok: false, code: 'GW-E-605', revision: this.configRevision }
    }
    const res = this.patchConfig(patch)
    if (!res.ok) return { ok: false, code: 'GW-E-601', errors: res.errors.slice(0, 30) }
    return {
      ok: true,
      revision: this.configRevision,
      config: cloneJson(this.cfg as unknown as Record<string, unknown>),
      ...(res.warnings ? { warnings: res.warnings } : {}),
    }
  }

  sessionIndexes(): string[] {
    return this.sessions.list().map((e) => e.index)
  }

  /**
   * v1.27：统一错误登记 —— 指标（errors_total{scope}）+ 脱敏日志（限流）+ 最近错误摘要（有界 32 组）。
   * 不保存 agentId、工作区路径或原始错误堆栈；调用方负责将业务审计事件另行写入 auditLog。
   */
  recordError(scope: string, err: unknown, code?: string): void {
    try {
      const scopeKey = safeToken(scope, 32) || 'unknown'
      const codeKey = code ? safeToken(code, 24) : undefined
      const key = `${scopeKey}|${codeKey ?? ''}`
      const summary = redactText(err, 140)
      const at = this.now()
      const prev = this.errors.get(key)
      const rec: DiagnosticsError = {
        scope: scopeKey,
        ...(codeKey ? { code: codeKey } : {}),
        count: (prev?.count ?? 0) + 1,
        lastAt: at,
        summary,
      }
      this.errors.set(key, rec)
      if (this.errors.size > 32) {
        let oldestKey: string | null = null
        let oldestAt = Number.POSITIVE_INFINITY
        for (const [k, v] of this.errors) {
          if (v.lastAt < oldestAt) {
            oldestAt = v.lastAt
            oldestKey = k
          }
        }
        if (oldestKey !== null) this.errors.delete(oldestKey)
      }
      this.metrics.inc('errors_total', { scope: scopeKey })
      this.log.warn(
        'error_recorded',
        { scope: scopeKey, ...(codeKey ? { code: codeKey } : {}), summary, count: rec.count },
        { throttleKey: `error:${key}` },
      )
    } catch {
      // 错误登记自身绝不外抛
    }
  }

  errorSummary(limit = 8): DiagnosticsError[] {
    const n = Math.max(1, Math.min(32, Math.floor(limit)))
    return [...this.errors.values()]
      .sort((a, b) => b.lastAt - a.lastAt || b.count - a.count)
      .slice(0, n)
      .map((e) => ({ ...e }))
  }

  /** v1.27：完整诊断快照（GET /api/tool-gateway/diagnostics）。 */
  diagnostics(): DiagnosticsSnapshot {
    const p = this.stateStore?.stats()
    return {
      version: VERSION,
      apiVersion: API_VERSION,
      now: this.now(),
      metrics: this.metrics.snapshot(),
      errors: this.errorSummary(32),
      steps: {
        stats: this.stepBuffer.stats(),
        recent: this.stepBuffer.recent(50),
      },
      logs: this.log.recent(100),
      logStats: this.log.stats(),
      ...(p
        ? {
            persistence: {
              writes: p.writes,
              writeFailures: p.writeFailures,
              coalesced: p.coalesced,
              lastWriteMs: p.lastWriteMs,
              bytes: p.bytes,
            },
          }
        : {}),
    }
  }

  /** 持久化使用统计（dispose 时）。 */
  flushUsage(): Promise<void> {
    return this.workspace.usage.flush(this.now(), this.cfg.workspace.autoPull.windowDays + 2)
  }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise
    this.disposed = true
    if (this.poolCacheTimer) {
      clearTimeout(this.poolCacheTimer)
      this.poolCacheTimer = null
    }
    // v1.8：02 §4.5 生命周期审计 —— 清理前记录 gateway_disposed（旧测试同步断言该审计仍立即可见）
    this.auditLog.push({ kind: 'gateway_disposed', actor: 'system' })
    for (const entry of this.sessions.list()) {
      this.workspace.releaseSession(entry.index)
      this.cleanupEntry(entry, 'disposed')
    }
    this.adapterDegraded = false
    this.degradedReason = undefined
    // v1.26：宿主桌面更新优雅退出窗口为 10s；dispose 全程受 4s 预算约束，
    // 在途任务与写盘超时后不再无限等待（剩余写盘最多到预算即放行），避免 shutdown 未确认被 SIGTERM。
    this.disposePromise = this.disposeWithinBudget()
    return this.disposePromise
  }

  private async disposeWithinBudget(): Promise<void> {
    const started = performance.now()
    const budget = this.disposeBudgetMs
    const deadline = started + budget
    let timedOut = false
    // 阶段一：在途 pre-step / agent-disposed 任务收敛，最多占用一半预算
    const drainDeadline = started + Math.floor(budget * 0.5)
    let drainTimedOut = false
    while (this.pendingTasks.size > 0) {
      const remain = drainDeadline - performance.now()
      if (remain <= 0) {
        drainTimedOut = true
        break
      }
      const r = await settleWithin(Promise.allSettled(this.pendingTasks), remain)
      if (r === 'timeout') {
        drainTimedOut = true
        break
      }
    }
    if (drainTimedOut) {
      timedOut = true
      this.metrics.inc('dispose_pending_timeout_total')
    }
    // 阶段二：使用统计与状态落盘并行执行，受总预算剩余时间约束
    const flushes: Array<Promise<unknown>> = [
      this.flushUsage().catch((err) => {
        this.metrics.inc('usage_flush_failed_total')
        this.recordError('usage_flush', err)
      }),
    ]
    if (this.stateStore && this.persistenceLoaded && this.cfg.persistence.enabled) {
      flushes.push(
        (async (): Promise<void> => {
          try {
            if (this.cfg.persistence.cacheEnabled)
              this.stateStore!.setPoolCache(this.pool.exportCache())
            await this.stateStore!.flush()
          } catch (err) {
            this.metrics.inc('state_flush_failed_total')
            this.recordError('state_flush', err)
          }
        })(),
      )
    }
    const remain = Math.max(0, deadline - performance.now())
    const r = await settleWithin(Promise.allSettled(flushes), remain)
    if (r === 'timeout') {
      timedOut = true
      this.metrics.inc('dispose_flush_timeout_total')
    }
    if (drainTimedOut) {
      this.log.warn('dispose_pending_timeout', { budget_ms: budget })
    }
    if (timedOut) {
      this.metrics.inc('dispose_timeout_total')
      this.log.warn('dispose_flush_timeout', { budget_ms: budget })
    }
    const elapsed = performance.now() - started
    this.metrics.observe('dispose_ms', elapsed)
    this.log.info('dispose_complete', {
      ms: elapsed,
      budget_ms: budget,
      timed_out: timedOut,
      pending: this.pendingTasks.size,
    })
  }

  /** 测试辅助：当前会话内部状态（只读）。 */
  sessionState(agentId: string): SessionState | undefined {
    return this.sessions.get(agentId)?.state
  }

  /** 测试辅助：最近一次决策。 */
  lastDecision(agentId: string): Decision | undefined {
    return this.lastDecisions.get(agentId)
  }

  /** 测试辅助：某会话视图。 */
  sessionView(agentId: string): WorkspaceView | null {
    return this.views.get(agentId) ?? null
  }

  /** 测试辅助：关键词估算文本长度（保留导出用途）。 */
  estimateTokenText(text: string): number {
    return estimateTokens(text)
  }
}

export { agentKeyOf, buildKeywords }
export const __test = { sha256Hex }
