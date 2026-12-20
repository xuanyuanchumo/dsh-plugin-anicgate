import type {
  AuditEvent,
  BlockCode,
  GatewayStatus,
  ManualResult,
  PoolEntry,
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
import { normalizeConfig, type Config } from '../config.js'
import { estimateTokens, fingerprint as computeFingerprint } from '../cache/fingerprint.js'
import type {
  HostCapabilities,
  HookHandlers,
  HostAdapter,
  ToolsScopeFace,
} from '../host/adapter.js'
import type { EventSubscribe } from '../host/adapter.js'
import { HostAdapter as DefaultAdapter } from '../host/adapter.js'
import { AuditLog } from '../metrics/audit.js'
import { Metrics } from '../metrics/metrics.js'
import type { Decision, PoolSnapshot, SessionState, StepContext } from '../model/types.js'
import { buildKeywords, PoolRegistry, type HostToolDef } from '../pool/pool.js'
import { decideStep } from '../policy/decide.js'
import { SessionStore, type SessionEntry } from '../session/session.js'
import { sha256Hex } from '../cache/sha256.js'
import { dedupe } from '../util/text.js'
import { WorkspaceManager, type ResolvedWorkspace } from '../workspace/manager.js'
import type { WorkspaceView } from '../workspace/types.js'

const VERSION = '1.4.0'
const HINT_CAP = 16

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
  hostVersion?: string
  /** 宿主事件订阅（Cordis ctx.on），用于挂载 `tools/pre-execute` 瀑布兜底。 */
  hostOn?: EventSubscribe
  /** 配置热更新回调（面板 PUT /config 后由桥调用）。 */
  applyConfig?: (next: Config) => void
}

/** 纯 JSON 深拷贝：配置只读输出用（无 undefined / 无循环）。 */
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function agentKeyOf(agent: AgentLike | undefined): string {
  const id = agent?.sessionId ?? agent?.session?.id ?? agent?.id ?? agent?.session?.header?.cwd
  return typeof id === 'string' && id.length > 0 ? id : 'unknown'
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
  readonly pool: PoolRegistry
  readonly sessions: SessionStore
  readonly workspace: WorkspaceManager
  private readonly adapter: HostAdapter
  private readonly now: () => number
  private readonly toolsSource?: () => HostToolDef[]
  private readonly capabilities: HostCapabilities
  private readonly hostVersion: string
  private readonly hostOn?: EventSubscribe
  private readonly agentRefs = new Map<string, AgentLike>()
  private readonly lastDecisions = new Map<string, Decision>()
  private readonly views = new Map<string, WorkspaceView>()
  private configRevision = 1
  private poolVersionChecked = -1
  private usageCounter = 0
  private inited: Promise<void> | null = null
  private cfgApplyHook?: (next: Config) => void

  constructor(opts: GatewayCoreOptions = {}) {
    this.now = opts.now ?? (() => Date.now())
    this.capabilities = opts.capabilities ?? DEFAULT_CAPS
    this.hostVersion = opts.hostVersion ?? 'unknown'
    this.hostOn = opts.hostOn
    this.adapter = opts.adapter ?? new DefaultAdapter()
    const normalized = normalizeConfig(opts.config ?? {})
    this.cfg = normalized.config
    const initErrors = normalized.errors
    this.cfgApplyHook = opts.applyConfig
    this.auditLog = new AuditLog({
      now: this.now,
      maxEntries: () => this.cfg.audit.maxEntries,
      retentionDays: () => this.cfg.audit.retentionDays,
      onEvent: (ev) => {
        if (this.cfg.audit.logToHost) opts.onAudit?.(ev)
      },
    })
    this.pool = new PoolRegistry(this.cfg, {
      now: this.now,
      onAudit: (ev) => this.auditLog.push(ev),
    })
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
    })
    this.toolsSource = opts.toolsSource
  }

  init(): Promise<void> {
    if (!this.inited) this.inited = this.workspace.init().catch(() => undefined)
    return this.inited
  }

  config(): Config {
    return this.cfg
  }

  configRevisionNumber(): number {
    return this.configRevision
  }

  /** 启动/热更新配置（内部：已校验）。 */
  applyNormalizedConfig(next: Config, revision: number): void {
    this.cfg = next
    this.configRevision = revision
    this.pool.setConfig(next)
    this.views.clear()
  }

  /** 面板 PUT /config：合并→校验→应用；返回错误路径列表（失败不改动）。 */
  patchConfig(patch: unknown): { ok: boolean; errors: string[]; config?: Config } {
    const res = normalizeConfig(patch, this.cfg)
    if (!res.ok) return { ok: false, errors: res.errors }
    this.configRevision += 1
    this.applyNormalizedConfig(res.config, this.configRevision)
    this.auditLog.push({
      kind: 'config_updated',
      actor: 'user',
      detail: { revision: this.configRevision },
    })
    this.cfgApplyHook?.(res.config)
    return { ok: true, errors: [], config: res.config }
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

  /** 从宿主 tools.getAll() 拉取定义并重建池（异常保留旧快照）。 */
  refreshPoolFromTools(): PoolSnapshot {
    if (this.toolsSource) {
      try {
        this.pool.rebuild(this.toolsSource())
      } catch (err) {
        this.metrics.inc('pool_rebuild_failed_total')
        this.auditLog.push({
          kind: 'pool_rebuild_failed',
          actor: 'system',
          reasonCode: 'GW-E-201',
          detail: { error: String((err as Error)?.message ?? err).slice(0, 60) },
        })
      }
    }
    this.sweepPending()
    this.poolVersionChecked = this.pool.current().version
    return this.pool.current()
  }

  private sweepPending(): void {
    const removed = this.pool.sweepPending()
    if (removed > 0) this.metrics.inc('manifest_pending_expired_total', undefined, removed)
  }

  // —— 宿主事件接入（index.ts 调用） ——

  async onPreStep(agent: AgentLike, payload?: Record<string, unknown>): Promise<void> {
    if (!this.cfg.enabled) return
    const started = performance.now()
    await this.init()
    const key = agentKeyOf(agent)
    const entry = this.sessions.ensure(key)
    this.agentRefs.set(key, agent)
    this.sessions.touch(entry)
    this.attachAgent(entry, agent)

    if (this.poolVersionChecked !== this.pool.current().version || entry.state.steps === 0)
      this.refreshPoolFromTools()
    else if (this.pool.pendingCount() > 0) this.sweepPending()

    const pool = this.pool.current()
    const fact = this.readWorkspaceFact(agent)
    let ws: ResolvedWorkspace
    try {
      ws = this.workspace.resolveFact(fact.raw, fact.source, {
        hostId: fact.hostId,
        sessionId: entry.index,
      })
    } catch {
      ws = this.workspace.resolveFact(null, 'none', { sessionId: entry.index })
      this.metrics.inc('workspace_resolve_failed_total')
    }
    this.views.set(key, ws.view)

    // —— workspaceStep（12 A14）：首步/切换冻结快照；收紧由 decideStep [3] 对账 ——
    const state = entry.state
    const rt = entry.runtime
    const firstStep = !rt.snapshotFrozen
    const switched = state.workspaceKey !== ws.keyString
    let prepared: SessionState = state
    if (firstStep || switched) {
      prepared = {
        ...state,
        workspaceKey: ws.keyString,
        pinnedSnapshot: ws.view.mode === 'custom' ? [...ws.view.pinnedEff] : [],
        workspaceRevision: ws.view.revision,
        workspaceOverBudget: ws.view.overBudget,
        cooldownRemaining: 0,
      }
      if (!firstStep && switched) {
        // 目录切换：保留仍在新视图内可见的活跃工具（decideStep [3] 会剔除范围外）
        this.metrics.inc('workspace_switches_total')
        this.auditLog.push({
          kind: 'workspace_switched',
          actor: 'policy',
          workspace: ws.index ?? undefined,
        })
      }
    } else if (
      !firstStep &&
      this.cfg.workspace.applyMode === 'immediate' &&
      ws.profile &&
      state.workspaceRevision !== ws.view.revision
    ) {
      prepared = {
        ...prepared,
        pinnedSnapshot: ws.view.mode === 'custom' ? [...ws.view.pinnedEff] : [],
        workspaceRevision: ws.view.revision,
        workspaceOverBudget: ws.view.overBudget,
      }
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
    const stepKey = typeof payload?.stepKey === 'string' ? payload.stepKey : null
    const ctx: StepContext = {
      stepKey,
      messages: texts,
      workspaceFacts: wsFacts,
      now: this.now(),
      ptc: Boolean(payload?.ptc || payload?.ptcActive),
      workspaceView: ws.view,
    }
    const t0 = performance.now()
    const decision = decideStep({ state: prepared, pool, texts, cfg: this.cfg, ctx })
    this.metrics.observe('filter_ms', performance.now() - t0)
    this.metrics.observe('step_ms', performance.now() - started)

    const merged: SessionState = { ...prepared, ...decision.nextState }
    entry.state = merged
    this.lastDecisions.set(key, decision)

    // —— 适配层：可见集变化时重施 restrict ——
    if (decision.changed || firstStep || switched || rt.adapterDisposer === null) {
      this.applyVisibility(entry, agent, ws.view)
    }
    rt.snapshotFrozen = true
    rt.pendingReconcile = false
    rt.boundKey = ws.keyString
    rt.boundIndex = ws.index
    rt.boundSource = ws.source
    rt.lastObservedCanonical = ws.key?.canonical ?? null

    // —— 审计与指标 ——
    this.metrics.inc('steps_total')
    if (decision.changed) {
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
    if (decision.reasons.some((r) => r.type === 'workspace_reconcile'))
      this.auditLog.push({
        kind: 'workspace_reconciled',
        actor: 'policy',
        workspace: ws.index ?? undefined,
        detail: { reason: 'step' },
      })
  }

  /** 由 index.ts 在 agent/created 时调用（可选：提前挂 hook）。 */
  onAgentCreated(agent: AgentLike): void {
    if (!this.cfg.enabled) return
    const key = agentKeyOf(agent)
    const entry = this.sessions.ensure(key)
    this.agentRefs.set(key, agent)
    this.attachAgent(entry, agent)
  }

  async onAgentDisposed(agent: AgentLike): Promise<void> {
    const key = agentKeyOf(agent)
    const entry = this.sessions.get(key)
    if (!entry) return
    const boundKey = entry.runtime.boundKey
    this.cleanupEntry(entry, 'disposed')
    this.agentRefs.delete(key)
    if (boundKey) {
      this.workspace.releaseSession(entry.index)
      try {
        await this.workspace.evaluateAutoPull(boundKey, entry.index)
      } catch {
        this.metrics.inc('auto_pull_failed_total')
      }
    }
  }

  /** 配置热更新后由 index.ts 调用：清空缓存并重算视图（下一步生效）。 */
  onConfigApplied(): void {
    this.views.clear()
    for (const entry of this.sessions.list()) entry.state.needBaseResolve = true
  }

  private cleanupEntry(entry: SessionEntry, reason: 'disposed' | 'evicted'): void {
    try {
      for (const d of entry.runtime.hookDisposers) d()
    } catch {
      // ignore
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
    if (!this.cfg.enabled) return { allow: true }
    const entry = this.sessions.get(agentId)
    if (!entry) return { allow: true }
    const state = entry.state
    const pool = this.pool.current()
    const view = this.views.get(agentId) ?? null
    const custom = view !== null && view.mode === 'custom'
    const rec = pool.byName.get(name)

    // 放行：活跃；未纳管 pass-through；observe-only
    if (state.activeSet.has(name)) return { allow: true }
    if (this.cfg.mode === 'observe-only') return { allow: true }
    if (this.cfg.unmanagedPolicy === 'pass-through' && (!rec || rec.manifestStatus !== 'managed')) {
      if (custom && view && (view.denied.has(name) || !view.allowed.has(name))) {
        // 工作空间禁止/范围外对未纳管工具同样生效
      } else {
        return { allow: true }
      }
    }

    let code: BlockCode
    if (!rec || !rec.registered) code = 'NOT_REGISTERED'
    else if (rec.availability !== null && !rec.availability.available) code = 'UNAVAILABLE'
    else if (custom && view && view.denied.has(name)) code = 'WORKSPACE_DENIED'
    else if (state.denied.has(name)) code = 'USER_DENIED'
    else if (state.suspended.has(name)) code = 'SUSPENDED'
    else if (custom && view && !view.allowed.has(name)) code = 'WORKSPACE_SCOPE_BLOCKED'
    else if (rec.manifest?.hints?.unlockPolicy === 'manual') code = 'MANUAL_ONLY'
    else code = 'NOT_REGISTERED'
    if (!state.feedbackQueue.includes(name) && state.feedbackQueue.length < 8)
      state.feedbackQueue.push(name)
    this.metrics.inc('hidden_calls_blocked_total', { code })
    this.auditLog.push({
      kind: 'hidden_call_blocked',
      actor: 'guard',
      tool: name,
      reasonCode: code,
      workspace: view?.index ?? undefined,
    })
    return {
      allow: false,
      code,
      reason: `工具「${name}」当前不在本会话可见工具集中（${code}）。已记录为解锁候选；如为禁止项请调整工作空间策略。`,
    }
  }

  private visibleCall(agentId: string, name: string): void {
    const entry = this.sessions.get(agentId)
    if (!entry || !this.cfg.enabled) return
    if (name === 'gateway_status') return
    this.workspace.usage.recordUsage(`s:${entry.index}`, name, this.now())
    this.metrics.inc('tool_calls_total')
    this.usageCounter += 1
    if (this.usageCounter % 20 === 0) void this.workspace.usage.flush(this.now())
  }

  private visibleSetOf(
    state: SessionState,
    view: WorkspaceView | null,
    pool: PoolSnapshot,
  ): Set<string> {
    const visible = new Set<string>()
    for (const n of state.activeSet) visible.add(n)
    const custom = view !== null && view.mode === 'custom'
    if (this.cfg.unmanagedPolicy === 'pass-through') {
      for (const rec of pool.all) {
        if (rec.manifestStatus === 'managed' || !rec.registered) continue
        if (rec.availability !== null && !rec.availability.available) continue
        if (custom && view && (view.denied.has(rec.name) || !view.allowed.has(rec.name))) continue
        if (state.denied.has(rec.name)) continue
        visible.add(rec.name)
      }
    }
    // 未注册但活跃的（避免残留）：仅保留池中存在且可用的
    for (const n of visible) {
      const rec = pool.byName.get(n)
      if (!rec || !rec.registered) visible.delete(n)
    }
    return visible
  }

  private applyVisibility(entry: SessionEntry, agent: AgentLike, view: WorkspaceView | null): void {
    const rt = entry.runtime
    if (this.cfg.mode === 'observe-only' || !this.capabilities.restrict) {
      const degraded = this.cfg.mode !== 'observe-only' && rt.adapterMode !== 'observe-only'
      rt.adapterMode = 'observe-only'
      entry.state.adapterMode = 'observe-only'
      if (degraded) {
        this.metrics.inc('adapter_degraded_total')
        this.auditLog.push({
          kind: 'adapter_degraded',
          actor: 'system',
          reasonCode: 'GW-E-201',
          detail: { reason: 'restrict-unavailable' },
        })
      }
      return
    }
    const pool = this.pool.current()
    const visible = this.visibleSetOf(entry.state, view, pool)
    let sourceNames: string[] = []
    try {
      sourceNames = this.toolsSource?.().map((d) => d.name) ?? []
    } catch {
      // 宿主工具枚举失败时退回池快照，保证 applyVisibility 不抛出
    }
    const allNames = dedupe([...pool.names, ...sourceNames])
    const res = this.adapter.applyRestriction(agent.ctx?.tools, visible, allNames)
    if (res.ok) {
      try {
        rt.adapterDisposer?.()
      } catch {
        // ignore
      }
      rt.adapterDisposer = res.dispose
      rt.adapterMode = res.mode
      entry.state.adapterMode = res.mode
      if (res.dispose !== null) this.metrics.inc('restrict_applied_total')
    } else {
      rt.adapterMode = 'observe-only'
      entry.state.adapterMode = 'observe-only'
      this.metrics.inc('adapter_degraded_total')
      this.auditLog.push({
        kind: 'adapter_degraded',
        actor: 'system',
        reasonCode: 'GW-E-201',
        detail: { reason: (res.reason ?? 'restrict-failed').slice(0, 60) },
      })
    }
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
      if (svc && typeof svc.get === 'function' && session) {
        const got = svc.get(session)
        let raw: string | null = null
        if (typeof got === 'string') raw = got
        else if (got && typeof got === 'object') {
          const g = got as Record<string, unknown>
          if (typeof g.path === 'string') raw = g.path
          else if (typeof g.cwd === 'string') raw = g.cwd
          else if (typeof g.uri === 'string') raw = g.uri
          else if (typeof g.href === 'string') raw = g.href
        }
        if (raw) {
          let hostId: string | undefined
          try {
            const host = typeof svc.host === 'function' ? svc.host(session) : undefined
            if (typeof host === 'string' && host.length > 0) hostId = host
            else if (
              host &&
              typeof host === 'object' &&
              typeof (host as { id?: unknown }).id === 'string'
            )
              hostId = (host as { id: string }).id
          } catch {
            // host 读取失败按本地处理
          }
          return { raw, source: 'workingDirectory', ...(hostId ? { hostId } : {}) }
        }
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
    if (entry.state.activeSet.has(toolName))
      return { ok: true, activeSetSize: entry.state.activeSet.size }
    if (entry.state.activeSet.size >= this.cfg.maxActiveTools)
      return { ok: false, code: 'GW-E-401' }
    const tokens =
      [...entry.state.activeSet].reduce((s, n) => s + (pool.byName.get(n)?.tokens ?? 0), 0) +
      (rec.tokens ?? 0)
    if (tokens > this.cfg.maxActiveTokens) return { ok: false, code: 'GW-E-402' }
    entry.state.activeSet.add(toolName)
    entry.state.suspended.delete(toolName)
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
    const deniedLimit = Math.min(64, this.cfg.workspace.maxDeniedTools)
    if (!entry.state.denied.has(toolName) && entry.state.denied.size >= deniedLimit)
      return { ok: false, code: 'GW-E-306' }
    entry.state.denied.add(toolName)
    entry.state.activeSet.delete(toolName)
    entry.state.suspended.delete(toolName)
    this.reapplyAfterManual(entry)
    this.auditLog.push({ kind: 'manual_deny', actor: 'user', tool: toolName })
    return { ok: true, activeSetSize: entry.state.activeSet.size }
  }

  undeny(agentId: string | undefined, toolName: string): ManualResult {
    const { entry, error } = this.entryOrError(agentId)
    if (!entry) return error!
    entry.state.denied.delete(toolName)
    entry.state.needBaseResolve = true
    this.reapplyAfterManual(entry)
    this.auditLog.push({ kind: 'manual_undeny', actor: 'user', tool: toolName })
    return { ok: true, activeSetSize: entry.state.activeSet.size }
  }

  private reapplyAfterManual(entry: SessionEntry): void {
    const agent = this.agentRefs.get(entry.agentId)
    const view = this.views.get(entry.agentId) ?? null
    if (agent) this.applyVisibility(entry, agent, view)
    const decision: Decision = {
      nextState: {
        activeSet: new Set(entry.state.activeSet),
        denied: new Set(entry.state.denied),
        suspended: new Set(entry.state.suspended),
      },
      changed: true,
      nextFingerprint: computeFingerprint(
        this.pool.current(),
        [...entry.state.activeSet].filter((n) => this.pool.current().byName.has(n)).sort(),
      ),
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
  }

  evaluate(agentId: string): ManualResult {
    const entry = this.sessions.get(agentId)
    if (!entry) return { ok: false, code: 'GW-E-504' }
    const agent = this.agentRefs.get(agentId)
    if (!agent) return { ok: false, code: 'GW-E-504' }
    void this.onPreStep(agent, { stepKey: null, messages: [] })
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
    const baseCandidate =
      this.cfg.baseTools.includes(toolName) || rec?.manifest?.hints?.baseCandidate === true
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
    else if (inPool)
      explain.nextStepHint = managed
        ? '下一步若消息命中标签/关键词将自动解锁，或在面板手动解锁。'
        : '未纳管工具：不会自动解锁，可在面板手动固定/解锁。'
    else explain.nextStepHint = '工具不在工具池（未注册或已卸载）。'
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
    if (res.ok) this.views.clear()
    return res
  }

  async deleteWorkspace(index: string, opts: { ifMatch: number }): Promise<WorkspaceResult> {
    await this.init()
    const res = await this.workspace.deleteWorkspace(index, opts)
    if (res.ok) this.views.clear()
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
    if (res.ok) this.views.clear()
    return res
  }

  /** 保存前预览（纯计算，不落盘）。 */
  previewWorkspace(
    index: string,
    patch: unknown,
  ): { ok: boolean; message?: string; preview?: import('../contracts.js').WorkspacePreview } {
    return this.workspace.previewWorkspace(index, patch)
  }

  status(agentId?: string): GatewayStatus {
    const pool = this.pool.current()
    const entries = this.sessions.list()
    const wsState = this.workspace.storeState()
    const configured = wsState.profiles.length
    const sessionEntry = agentId ? this.sessions.get(agentId) : undefined
    const sessionView = agentId ? this.views.get(agentId) : undefined
    const status: GatewayStatus = {
      gateway: {
        version: VERSION,
        apiVersion: this.apiVersion,
        enabled: this.cfg.enabled,
        mode: this.cfg.mode,
        degraded: wsState.degraded !== 'none',
        ...(wsState.degraded !== 'none'
          ? { degradedReason: `workspace_store_${wsState.degraded}` }
          : {}),
        configRevision: this.configRevision,
        workspaces: {
          total: wsState.index.size,
          configured,
          degraded: wsState.degraded === 'none' ? null : wsState.degraded,
        },
        capabilities: { ...this.capabilities },
      },
      pool: {
        total: pool.all.length,
        available: pool.available.length,
        managed: pool.managedCount,
        unmanaged: pool.unmanagedCount,
        pending: pool.pendingCount,
        overflow: pool.overflow,
        tokenEstimateTotal: pool.totalTokens,
      },
      sessions: entries.map((e) => {
        const s: GatewayStatus['sessions'][number] = {
          index: e.index,
          startedAt: e.startedAt,
          steps: e.state.steps,
          activeCount: e.state.activeSet.size,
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
      const hint = decision
        ? decision.candidates
            .filter((c) => c.eligible && c.score >= this.cfg.autoUnlockThreshold)
            .slice(0, HINT_CAP)
            .map((c) => c.name)
        : []
      const session: NonNullable<GatewayStatus['session']> = {
        index: sessionEntry.index,
        baseSet: [...st.baseSet],
        activeSet: sortedActive,
        suspended: [...st.suspended].sort(),
        denied: [...st.denied].sort(),
        overBudget: st.overBudget || st.workspaceOverBudget,
        fingerprint: st.appliedFingerprint ?? '',
        cacheHitStreak: st.cacheHitStreak,
        fingerprintChanges: st.fingerprintChanges,
        cooldownRemaining: st.cooldownRemaining,
        tokenEstimate,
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
    return pool.all.map((rec) => {
      let stateLabel: PoolEntry['state']
      if (entry) {
        if (entry.state.activeSet.has(rec.name)) stateLabel = 'active'
        else if (entry.state.suspended.has(rec.name)) stateLabel = 'suspended'
        else if (entry.state.denied.has(rec.name)) stateLabel = 'denied'
        else if (rec.manifest?.hints?.unlockPolicy === 'manual') stateLabel = 'manual'
        else stateLabel = 'absent'
      } else {
        stateLabel = rec.manifest?.hints?.unlockPolicy === 'manual' ? 'manual' : 'absent'
      }
      const item: PoolEntry = {
        name: rec.name,
        managed: rec.manifestStatus === 'managed',
        available: rec.availability === null || rec.availability.available,
        tokens: rec.tokens,
        tags: [...rec.tags],
        baseCandidate:
          this.cfg.baseTools.includes(rec.name) || rec.manifest?.hints?.baseCandidate === true,
        state: stateLabel,
        pluginId: rec.pluginId,
      }
      if (rec.availability?.reasonCode) item.reasonCode = rec.availability.reasonCode
      return item
    })
  }

  /** 会话短索引 → agentId（HTTP 桥内部用）。 */
  agentIdOfSessionIndex(index: string): string | null {
    return this.sessions.byIndex(index)?.agentId ?? null
  }

  /** 面板审计列表（最新在前；kind 前缀过滤）。 */
  auditEvents(limit = 100, kind?: string): AuditEvent[] {
    return this.auditLog.list(limit, kind)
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
    }
  }

  sessionIndexes(): string[] {
    return this.sessions.list().map((e) => e.index)
  }

  /** 持久化使用统计（dispose 时）。 */
  flushUsage(): Promise<void> {
    return this.workspace.usage.flush(this.now())
  }

  dispose(): void {
    for (const entry of this.sessions.list()) this.cleanupEntry(entry, 'evicted')
    void this.flushUsage()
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
