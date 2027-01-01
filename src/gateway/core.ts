/** v1.36：网关核心对外入口（领域实现分层于 core-base ~ core-service 与 core-helpers）。 */
import { sha256Hex } from '../cache/sha256.js'
import type { DiagnosticsSnapshot, GatewayStatus, ToolGatewayService } from '../contracts.js'
import { API_VERSION } from '../contracts.js'
import { buildGatewayStatus } from './status-builder.js'
import { GatewayCoreSession } from './core-session.js'

const VERSION = '1.43.0'

/**
 * 网关核心编排：事件驱动、策略纯函数、宿主适配、审计与指标、工作空间策略。
 * 不依赖 Cordis 运行时（index.ts 负责事件接入），可脱离宿主在测试中驱动。
 */
export class GatewayCore extends GatewayCoreSession implements ToolGatewayService {
  status(agentId?: string): GatewayStatus {
    const pool = this.pool.current()
    const wsState = this.workspace.storeState()
    const adapterDegradedActive =
      this.adapterDegraded && this.cfg.enabled && this.effectiveMode() !== 'observe-only'
    const wsDegraded = wsState.degraded !== 'none'
    const degradedReason = adapterDegradedActive
      ? (this.degradedReason ?? 'RESTRICT_FAILED')
      : wsDegraded
        ? `workspace_store_${wsState.degraded}`
        : undefined
    const sessionEntry = agentId ? this.sessions.get(agentId) : undefined
    const sessionView = agentId ? this.views.get(agentId) : undefined
    const stats = this.stateStore?.stats()
    return buildGatewayStatus({
      version: VERSION,
      apiVersion: this.apiVersion,
      cfg: this.cfg,
      pool,
      entries: this.sessions.list(),
      wsState,
      hostWs: this.workspace.hostStatus(),
      adapterDegradedActive,
      degradedReason,
      effectiveMode: this.effectiveMode(),
      nextProbeAt: this.nextProbeAt,
      nowMs: this.now(),
      configRevision: this.configRevision,
      capabilities: this.capabilities,
      persistence: {
        configured: this.stateStore !== null,
        enabled: Boolean(this.stateStore && this.cfg.persistence.enabled),
        loaded: this.persistenceLoaded,
        degraded: this.stateStoreDegraded,
        cacheEnabled: Boolean(this.cfg.persistence.cacheEnabled),
        auditEnabled: Boolean(this.cfg.persistence.auditEnabled),
        snapshots:
          this.stateStore && this.persistenceLoaded ? this.stateStore.loadResultInfo().sessions : 0,
        ...(stats
          ? {
              stats: {
                writes: stats.writes,
                writeFailures: stats.writeFailures,
                coalesced: stats.coalesced,
                lastWriteMs: stats.lastWriteMs,
                bytes: stats.bytes,
              },
            }
          : {}),
      },
      errors: this.errorSummary(5),
      sessionEntry,
      sessionView,
      lastDecision: sessionEntry ? this.lastDecisions.get(sessionEntry.agentId) : undefined,
      visibleSet: sessionEntry
        ? this.visibleSetOf(sessionEntry.state, sessionView ?? null, pool)
        : new Set<string>(),
      universe: sessionEntry ? this.sessionUniverseFor(sessionEntry) : null,
      presetToolset: sessionEntry ? this.presetToolsetFor(sessionEntry) : [],
      presetToolsetBaseActive: this.presetToolsetBaseActive(),
    })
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
}

export { buildKeywords } from '../pool/pool.js'
export const __test = { sha256Hex }
export {
  type AgentLike,
  type GatewayCoreOptions,
  agentOfPayload,
  agentKeyOf,
  sessionIdOf,
  deriveStepKey,
  extractMessageText,
} from './core-helpers.js'
