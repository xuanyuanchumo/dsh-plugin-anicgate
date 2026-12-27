/**
 * v1.30：网关状态投影纯函数域（从 gateway/core.ts 的 status() 拆分）。
 * 输入工具池快照、会话存储快照、工作空间状态、持久化/降级观测与宿主能力，输出 GatewayStatus；
 * 不读写存储、不触发策略重算、不发射指标/审计。
 */
import type { DiagnosticsError, GatewayStatus, HostWorkspaceSyncInfo } from '../contracts.js'
import type { Config } from '../config.js'
import { isOpenAdmission } from '../config.js'
import type { HostCapabilities } from '../host/adapter.js'
import type { Decision, PoolSnapshot } from '../model/types.js'
import { resolveBase } from '../policy/base.js'
import { computeEffectiveBudget } from '../policy/budget.js'
import type { SessionEntry } from '../session/session.js'
import { sessionRefOf } from '../shared/session-ref.js'
import { cmpStr } from '../util/text.js'
import type { WorkspaceView } from '../workspace/types.js'
import type { WorkspaceStoreState } from '../workspace/types.js'

/** 面板/状态提示候选上限（与决策 hint 上限一致）。 */
export const STATUS_HINT_CAP = 16

export interface PersistenceStatusInput {
  configured: boolean
  enabled: boolean
  loaded: boolean
  degraded: 'none' | 'backup' | 'reset'
  cacheEnabled: boolean
  auditEnabled: boolean
  snapshots: number
  stats?: {
    writes: number
    writeFailures: number
    coalesced: number
    lastWriteMs: number
    bytes: number
  }
}

export interface GatewayStatusInput {
  version: string
  apiVersion: string
  cfg: Config
  pool: PoolSnapshot
  entries: SessionEntry[]
  wsState: WorkspaceStoreState
  hostWs: HostWorkspaceSyncInfo
  adapterDegradedActive: boolean
  degradedReason: string | undefined
  effectiveMode: 'scope-restrict' | 'observe-only'
  nextProbeAt: number
  nowMs: number
  configRevision: number
  capabilities: HostCapabilities
  persistence: PersistenceStatusInput
  errors: DiagnosticsError[]
  sessionEntry: SessionEntry | undefined
  sessionView: WorkspaceView | undefined
  lastDecision: Decision | undefined
  /** 当 sessionEntry 存在时，该会话当前可见工具名集合。 */
  visibleSet: ReadonlySet<string>
  /** 当 sessionEntry 存在时，该会话预设 universe（null 表示不做预设过滤）。 */
  universe: ReadonlySet<string> | null
  /** 当 sessionEntry 存在时，该会话预设官方工具集（PTC 直通时为空）。 */
  presetToolset: string[]
  presetToolsetBaseActive: boolean
}

/** v1.30：构建 GatewayStatus（语义与 v1.29 完全一致）。 */
export function buildGatewayStatus(input: GatewayStatusInput): GatewayStatus {
  const { cfg, pool, entries, wsState, hostWs, sessionEntry, sessionView } = input
  const configured = wsState.profiles.length
  const pluginGroups = new Set<string>()
  let hasUnowned = false
  for (const rec of pool.all) {
    if (typeof rec.pluginId === 'string' && rec.pluginId.length > 0) pluginGroups.add(rec.pluginId)
    else hasUnowned = true
  }
  const adapterDegradedActive = input.adapterDegradedActive
  const wsDegraded = wsState.degraded !== 'none'
  // v1.20：默认可见集投影（不含会话级解锁/禁止；用于面板总览展示预计 token 节省）
  const base = resolveBase(pool, cfg)
  const baseVisible = new Set(base.baseSet)
  for (const n of pool.internalNames) {
    const rec = pool.byName.get(n)
    if (rec && rec.registered && (rec.availability === null || rec.availability.available))
      baseVisible.add(n)
  }
  if (cfg.unmanagedPolicy === 'pass-through') {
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
      version: input.version,
      apiVersion: input.apiVersion,
      enabled: cfg.enabled,
      mode: cfg.mode,
      unmanagedPolicy: cfg.unmanagedPolicy,
      admissionPolicy: isOpenAdmission(cfg) ? 'open' : 'legacy-cap',
      effectiveMode: input.effectiveMode,
      degraded: adapterDegradedActive || wsDegraded,
      ...(input.degradedReason ? { degradedReason: input.degradedReason } : {}),
      ...(adapterDegradedActive
        ? { degradedRetryInMs: Math.max(0, input.nextProbeAt - input.nowMs) }
        : {}),
      configRevision: input.configRevision,
      workspaces: {
        total: wsState.index.size,
        configured,
        degraded: wsState.degraded === 'none' ? null : wsState.degraded,
        hostSupported: hostWs.supported,
        hostSynced: hostWs.synced,
      },
      capabilities: { ...input.capabilities },
      persistence: {
        configured: input.persistence.configured,
        enabled: input.persistence.enabled,
        loaded: input.persistence.loaded,
        degraded: input.persistence.degraded,
        cacheEnabled: input.persistence.cacheEnabled,
        auditEnabled: input.persistence.auditEnabled,
        snapshots: input.persistence.snapshots,
        ...(input.persistence.stats ? { ...input.persistence.stats } : {}),
      },
      errors: input.errors.map((e) => ({ ...e })),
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
      const ref = sessionRefOf(e.agentId)
      const s: GatewayStatus['sessions'][number] = {
        index: e.index,
        startedAt: e.startedAt,
        steps: e.state.steps,
        activeCount: e.state.activeSet.size,
        ...(ref ? { sessionRef: ref } : {}),
        ...(e.runtime.restoredFromDisk ? { restored: true } : {}),
      }
      const wi = e.runtime.boundIndex
      if (wi) s.workspaceIndex = wi
      return s
    }),
    session: null,
  }
  if (!sessionEntry) return status

  const st = sessionEntry.state
  const decision = input.lastDecision
  const profile = sessionEntry.runtime.boundKey
    ? (wsState.profiles.find((p) => p.key === sessionEntry.runtime.boundKey) ?? null)
    : null
  const sortedActive = pool.names.filter((n) => st.activeSet.has(n))
  const tokenEstimate = sortedActive.reduce((sum, n) => sum + (pool.byName.get(n)?.tokens ?? 0), 0)
  const ptcBypass = sessionEntry.runtime.ptcBypass
  const hint =
    ptcBypass || !decision
      ? []
      : decision.candidates
          .filter((c) => c.eligible && c.score >= cfg.autoUnlockThreshold)
          .slice(0, STATUS_HINT_CAP)
          .map((c) => c.name)
  const visibleSet = input.visibleSet
  let visibleTokens = 0
  for (const n of visibleSet) visibleTokens += pool.byName.get(n)?.tokens ?? 0
  visibleTokens = Math.min(pool.totalTokens, visibleTokens)
  const tokenSavedRatio =
    pool.totalTokens > 0
      ? Math.round(
          Math.max(0, Math.min(1, (pool.totalTokens - visibleTokens) / pool.totalTokens)) * 10000,
        ) / 10000
      : 0
  const universe = input.universe
  const presetToolCount =
    universe === null
      ? undefined
      : [...universe].filter((n) => !pool.internalNames.includes(n)).length
  // v1.29：预设官方工具集与最小常驻集观测（PTC 直通会话不适用）。
  const presetToolset = ptcBypass ? [] : input.presetToolset
  const presetToolsetCount = presetToolset.length
  const presetToolsetBaseActive = !ptcBypass && input.presetToolsetBaseActive
  const presetToolsetBaseCount =
    presetToolsetCount > 0 && presetToolsetBaseActive
      ? presetToolset.filter((n) => st.baseSet.includes(n) && st.activeSet.has(n)).length
      : 0
  const openAdmission = isOpenAdmission(cfg)
  const budget =
    ptcBypass || openAdmission
      ? { tools: 0, tokens: 0 }
      : st.effectiveToolBudget > 0 && st.effectiveTokenBudget > 0
        ? { tools: st.effectiveToolBudget, tokens: st.effectiveTokenBudget }
        : computeEffectiveBudget({ cfg, pool, baseSet: st.baseSet, ptc: false })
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
  const sessionRef = sessionRefOf(sessionEntry.agentId)
  const session: NonNullable<GatewayStatus['session']> = {
    index: sessionEntry.index,
    ...(sessionRef ? { sessionRef } : {}),
    baseSet: [...st.baseSet],
    activeSet: sortedActive,
    suspended: [...st.suspended].sort(),
    denied: [...st.denied].sort(),
    promotedTools: [...st.promotedTools].sort(),
    budgetTools: budget.tools,
    budgetTokens: budget.tokens,
    budgetDynamic: !ptcBypass && !openAdmission && cfg.dynamicBudgetEnabled,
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
  return status
}
