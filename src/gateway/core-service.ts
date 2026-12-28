/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：gateway_tools 命令、池/审计/配置视图、错误与生命周期收口。 */
import type {
  AuditEvent,
  AuditExportResult,
  AuditQuery,
  AuditQueryResult,
  DiagnosticsError,
  GatewayToolsResult,
  PoolEntry,
  PoolPluginsEnvelope,
} from '../contracts.js'
import { estimateTokens } from '../cache/fingerprint.js'
import { sanitizeHostPluginCatalog, type HostPluginCatalog } from '../host/plugin-catalog.js'
import { redactText, safeToken } from '../shared/redact.js'
import type { Decision, SessionState } from '../model/types.js'
import { resolveBase } from '../policy/base.js'
import { buildPoolEntries, buildPoolPlugins } from './pool-view.js'
import { runGatewayToolsCommand, type GatewayToolsCommandHost } from './tools-command.js'
import type { WorkspaceView } from '../workspace/types.js'
import { settleWithin, cloneJson } from './core-helpers.js'
import { GatewayCorePolicy } from './core-policy.js'

export abstract class GatewayCoreService extends GatewayCorePolicy {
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
      return runGatewayToolsCommand(this.toolsCommandHost(), agentId, rawArgs)
    } catch {
      // 防御性闭环：工具执行绝不以异常形式穿透宿主
      return {
        ok: false,
        action: 'invalid',
        error: { code: 'INTERNAL_ERROR', message: 'gateway_tools failed' },
      }
    }
  }

  /** v1.30：组装 gateway_tools 命令域宿主接口（拆分自 runGatewayTools，行为与 v1.29 一致）。 */
  protected toolsCommandHost(): GatewayToolsCommandHost {
    const pool = this.pool.current()
    return {
      cfg: this.cfg,
      pool,
      sessionOf: (agentId) => (agentId ? this.sessions.get(agentId) : undefined),
      viewOf: (agentId) => this.views.get(agentId) ?? null,
      visible: (entry, view) => this.visibleSetOf(entry.state, view, pool),
      isInSessionUniverse: (entry, name) => this.isInSessionUniverse(entry, name),
      search: (entry, query, limit) => this.searchGatewayTools(entry, query, limit),
      list: (entry, limit) => this.listGatewayTools(entry, limit),
      reapplyAfterManual: (entry) => this.reapplyAfterManual(entry),
      onDiscovery: (kind, _entry, outcome) => {
        if (kind === 'deactivate') {
          this.metrics.inc('discovery_deactivate_total', { result: outcome.resultKind })
          this.auditLog.push({
            kind: 'discovery_deactivate',
            actor: 'policy',
            workspace: outcome.viewIndex,
            detail: {
              requested: outcome.requested,
              deactivated: outcome.changed,
              refused: outcome.requested - outcome.changed,
              result: outcome.resultKind,
              ...(outcome.changed > 0 ? { tools: outcome.tools.join(',').slice(0, 120) } : {}),
            },
          })
        } else {
          this.metrics.inc('discovery_activate_total', { result: outcome.resultKind })
          this.auditLog.push({
            kind: 'discovery_activate',
            actor: 'policy',
            workspace: outcome.viewIndex,
            detail: {
              requested: outcome.requested,
              activated: outcome.changed,
              refused: outcome.requested - outcome.changed,
              result: outcome.resultKind,
              ...(outcome.changed > 0 ? { tools: outcome.tools.join(',').slice(0, 120) } : {}),
            },
          })
        }
      },
    }
  }

  poolEntries(agentId?: string): PoolEntry[] {
    const pool = this.pool.current()
    const entry = agentId ? this.sessions.get(agentId) : undefined
    const view = agentId ? (this.views.get(agentId) ?? null) : null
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
    return buildPoolEntries({ cfg: this.cfg, pool, entry, view, baseSet })
  }

  /**
   * v1.19：更新宿主插件目录快照（只读替换；不重置工具池或会话状态）。
   * plugin-apply.ts 在初始化、tools/change 与插件清单变更事件后调用。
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

  /** 面板工具池插件目录：宿主已安装插件元数据 + 当前工具池分组计数（v1.19；v1.30 投影委托 pool-view）。 */
  poolPlugins(agentId?: string): PoolPluginsEnvelope {
    return buildPoolPlugins(this.poolEntries(agentId), this.hostPluginCatalog)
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

  /** 持久化使用统计（dispose 时）。 */
  flushUsage(): Promise<void> {
    return this.workspace.usage.flush(this.now(), this.cfg.workspace.autoPull.windowDays + 2)
  }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise
    this.disposed = true
    this.disposeHostPreExecute()
    if (this.poolCacheTimer) {
      clearTimeout(this.poolCacheTimer)
      this.poolCacheTimer = null
    }
    // v1.8：02 §4.5 生命周期审计 —— 清理前记录 gateway_disposed（旧测试同步断言该审计仍立即可见）
    this.auditLog.push({ kind: 'gateway_disposed', actor: 'system' })
    for (const entry of this.sessions.list()) {
      this.workspace.releaseSession(entry.agentId)
      this.cleanupEntry(entry, 'disposed')
    }
    this.adapterDegraded = false
    this.degradedReason = undefined
    // v1.26：宿主桌面更新优雅退出窗口为 10s；dispose 全程受 4s 预算约束，
    // 在途任务与写盘超时后不再无限等待（剩余写盘最多到预算即放行），避免 shutdown 未确认被 SIGTERM。
    this.disposePromise = this.disposeWithinBudget()
    return this.disposePromise
  }

  protected async disposeWithinBudget(): Promise<void> {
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
