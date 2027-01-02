import type { Blocked, Reason } from '../contracts.js'
import { isOpenAdmission, type Config } from '../config.js'
import { fingerprint as computeFingerprint } from '../cache/fingerprint.js'
import type {
  BlockCode,
  Candidate,
  Decision,
  PoolSnapshot,
  SessionState,
  SessionStatePatch,
  StepContext,
} from '../model/types.js'
import type { WorkspaceView } from '../workspace/types.js'
import { cmpStr, dedupe, diffSet, sameStringSet } from '../util/text.js'
import { resolveBase } from './base.js'
import { applyOverrideToBase, sessionOverrideInfo } from './session-override.js'
import { computeEffectiveBudget } from './budget.js'
import { scoreCandidates } from './keywords.js'
import { isGovernedUnmanaged, isManualOnly } from '../pool/derive.js'

export interface DecideInput {
  state: SessionState
  pool: PoolSnapshot
  texts: readonly string[]
  cfg: Config
  ctx: StepContext
}

function tokensOf(pool: PoolSnapshot, active: ReadonlySet<string>): number {
  let sum = 0
  for (const n of active) sum += pool.byName.get(n)?.tokens ?? 0
  return sum
}

/**
 * 纯函数步进决策（12 A5，v1.3 工作空间感知）：
 * 入 = (state, pool, texts, cfg, ctx{stepKey, now, ptc, workspaceView})；出 = Decision（无 IO、无宿主调用）。
 * 优先级：denied > scope(w) > pinned(w) > base > 解锁；收紧即时对账、放宽仅新会话由 workspaceStep 负责。
 */
export function decideStep(input: DecideInput): Decision {
  const { state, pool, cfg, ctx } = input
  // [0] 幂等：同一 turn:step（stepKey）重复触发时返回无变更视图，不扣冷却、不递增 steps
  if (ctx.stepKey && state.lastStepKey === ctx.stepKey) {
    return {
      nextState: {},
      changed: false,
      nextFingerprint: state.appliedFingerprint ?? '',
      diff: { added: [], removed: [] },
      reasons: [],
      blocked: [],
      candidateCount: 0,
      candidates: [],
      tokenEstimate: tokensOf(pool, state.activeSet),
      manualOnly: [],
      warnings: ['DUPLICATE_STEP'],
    }
  }
  const view: WorkspaceView | null = ctx.workspaceView ?? null
  const custom = view !== null && view.mode === 'custom'
  const allowed: ReadonlySet<string> | null = custom ? view!.allowed : null
  const reasons: Reason[] = []
  const blocked: Blocked[] = []
  const warnings: string[] = []
  const openAdmission = isOpenAdmission(cfg)
  const deactivated = state.deactivated ?? new Set<string>()
  // v1.23：预设作用域全链路生效（seed / active 对账 / 反馈队列 / 候选打分 / 自动解锁）。
  const universe = ctx.presetUniverse ?? null
  const internal = new Set(pool.internalNames)
  const inUniverse = (n: string): boolean => universe === null || universe.has(n) || internal.has(n)

  // [1] base resolve (session_init / needBaseResolve / pool.version 变化)
  const needResolve =
    state.steps === 0 || state.needBaseResolve || state.basePoolVersion !== pool.version
  const active = new Set(state.activeSet)
  const suspended = new Set(state.suspended)
  let userDenied = state.denied
  if (needResolve) {
    // v1.13：池版本变化/重建时清理已注销工具的用户禁用项（保留 maxPoolTools 溢出工具），
    // 使后续工具重新注册时不被陈旧 denied 静默屏蔽（03 §4.2 / 12）。
    const known = new Set([...pool.names, ...pool.overflowNames])
    for (const n of state.denied) {
      if (!known.has(n)) {
        userDenied = new Set([...state.denied].filter((x) => known.has(x)))
        break
      }
    }
  }
  const denied = new Set(userDenied)
  if (view) for (const d of view.denied) denied.add(d)
  const overrideInfo = sessionOverrideInfo(ctx.sessionToolset, internal)
  const pinned = dedupe(state.pinnedSnapshot).filter((n) => !overrideInfo?.removed.has(n))

  let baseSet = state.baseSet
  let structuralChanged = false
  if (needResolve) {
    const r = resolveBase(pool, cfg, {
      universe: ctx.presetUniverse ?? null,
      promoted: [...(state.promotedTools ?? [])],
      excluded: deactivated,
      presetTools: ctx.presetTools ?? null,
    })
    const changedBase = !sameStringSet(
      new Set(state.baseSet),
      new Set(
        overrideInfo
          ? applyOverrideToBase(r.baseSet, overrideInfo, {
              pool,
              universe,
              denied,
              allowed,
              internal,
            })
          : r.baseSet,
      ),
    )
    baseSet = overrideInfo
      ? applyOverrideToBase(r.baseSet, overrideInfo, { pool, universe, denied, allowed, internal })
      : r.baseSet
    if (state.steps === 0) reasons.push({ type: 'session_init' })
    else if (changedBase) reasons.push({ type: 'base_union' })
    if (changedBase) structuralChanged = true
    // v1.8：B 为空且 allowEmptyBase=false 采用 P_av 兜底时给出可观察警告
    if (r.fallbackUsed) warnings.push('EMPTY_BASE_FALLBACK')
    for (const n of r.suspended) {
      if (!pinned.includes(n)) {
        suspended.add(n)
        blocked.push({ name: n, code: 'SUSPENDED' })
      }
    }
    for (const n of suspended) {
      const rec = pool.byName.get(n)
      if (!rec || !rec.registered || rec.availability === null || rec.availability.available) {
        suspended.delete(n)
        if (
          rec?.registered &&
          (rec.availability === null || rec.availability.available) &&
          state.steps > 0
        ) {
          reasons.push({ type: 'base_restore', tool: n })
        }
      }
    }
  }

  // v1.22：动态预算以当前基础集 B 为锚点（静态 maxActive* 为硬上限；PTC relax 在其上叠加）
  // v1.24：open 准入下预算不参与可行性判断（仅 legacy-cap 计算并强制执行）
  const budget = openAdmission
    ? { tools: 0, tokens: 0, relaxed: false }
    : computeEffectiveBudget({ cfg, pool, baseSet, ptc: Boolean(ctx.ptc) })
  const activeBudget = budget.tools
  const tokenBudget = budget.tokens
  const relax = budget.relaxed

  // [2] seed union: pinned(w) ∪ base，受 denied/scope/可用性约束
  for (const n of dedupe([...pinned, ...baseSet])) {
    if (deactivated.has(n) && !internal.has(n)) continue
    if (denied.has(n)) continue
    if (!inUniverse(n)) continue
    const rec = pool.byName.get(n)
    if (!rec || !rec.registered) continue
    // v1.8 U-01：deny 模式下未纳管工具不得进入 seed（避免 [2] 加入 / [3] 移除的每步抖动）
    // v1.20：网关内部入口工具不属于宿主未纳管工具，始终按 base/可见集规则处理
    if (
      cfg.unmanagedPolicy === 'deny' &&
      rec.manifestStatus !== 'managed' &&
      !pool.internalNames.includes(n)
    )
      continue
    if (rec.availability !== null && !rec.availability.available) {
      if (!pinned.includes(n)) suspended.add(n)
      continue
    }
    if (allowed !== null && !allowed.has(n)) continue
    if (!active.has(n)) {
      active.add(n)
      structuralChanged = true
    }
  }

  // [2.2] v1.8 P-08：非首步目录切换 → 丢弃旧空间解锁集，仅保留 seed = pinned ∪ base（已通过 [2] 约束）。
  // v1.41：会话级隐藏调用反馈激活（feedbackActivated）跨目录切换保留，再由 [3] 按新工作空间 allowed/denied 收紧，
  // 避免同一会话切换工作目录后高频工具再次触发 NOT_ACTIVE。
  const feedbackActivated = new Set(state.feedbackActivated ?? [])
  const manualActivated = new Set(state.manualActivated ?? [])
  const dropActive = (n: string): void => {
    active.delete(n)
    feedbackActivated.delete(n)
    manualActivated.delete(n)
  }
  if (ctx.workspaceSwitched) {
    const seed = new Set(
      [...pinned, ...baseSet, ...feedbackActivated].filter(
        (n) => !deactivated.has(n) || internal.has(n),
      ),
    )
    for (const n of active) {
      if (!seed.has(n)) {
        active.delete(n)
        structuralChanged = true
        reasons.push({ type: 'workspace_switch', tool: n })
      }
    }
  }

  // [2.5] 工作空间 pinned 冲突进入 blocked（便于 explain / status 解释；不改变 seed 结果）
  if (custom && view) {
    for (const c of view.conflicts) {
      if (
        (c.code === 'WORKSPACE_PINNED_DENIED' || c.code === 'WORKSPACE_PINNED_OUT_OF_SCOPE') &&
        !blocked.some((b) => b.name === c.tool && b.code === c.code)
      ) {
        blocked.push({ name: c.tool, code: c.code })
      }
    }
  }

  // [3] 对账：denied / 注销 / 不可用 / scope 外 → 移除
  for (const n of active) {
    if (state.denied.has(n)) {
      dropActive(n)
      structuralChanged = true
      reasons.push({ type: 'manual_deny', tool: n })
      continue
    }
    if (overrideInfo?.removed.has(n) && !feedbackActivated.has(n) && !manualActivated.has(n)) {
      // v1.44：removed 只决定最小常驻集剔除；动态/手工解锁的工具继续接受后续对账（工作空间/注销/不可用/deny/scope/预设域）。
      dropActive(n)
      structuralChanged = true
      reasons.push({ type: 'session_override', tool: n })
      continue
    }
    if (view?.denied.has(n)) {
      dropActive(n)
      structuralChanged = true
      reasons.push({ type: 'workspace_reconcile', tool: n })
      continue
    }
    const rec = pool.byName.get(n)
    if (!rec || !rec.registered) {
      dropActive(n)
      structuralChanged = true
      reasons.push({ type: 'tool_unregistered', tool: n })
      continue
    }
    if (rec.availability !== null && !rec.availability.available) {
      dropActive(n)
      suspended.add(n)
      structuralChanged = true
      reasons.push({ type: 'suspended_unavailable', tool: n })
      continue
    }
    if (
      cfg.unmanagedPolicy === 'deny' &&
      rec.manifestStatus !== 'managed' &&
      !pool.internalNames.includes(n)
    ) {
      // v1.8 U-01：热切 deny 后即时对账，移出未纳管工具（此前按 allow/observe 放行进入 active 的）
      dropActive(n)
      structuralChanged = true
      reasons.push({ type: 'unmanaged_reconcile', tool: n })
      continue
    }
    if (allowed !== null && !allowed.has(n)) {
      dropActive(n)
      structuralChanged = true
      reasons.push({ type: 'workspace_reconcile', tool: n })
      continue
    }
    if (!inUniverse(n)) {
      dropActive(n)
      structuralChanged = true
      reasons.push({ type: 'preset_reconcile', tool: n })
    }
  }
  // v1.8 P-08：custom 模式下将不在范围 E(w)=allowed 内的挂起项移出
  if (allowed !== null) {
    for (const n of suspended) {
      if (!allowed.has(n)) suspended.delete(n)
    }
  }

  // [3.5] feedbackQueue → 解锁尝试：只接受已纳管且非 manual/denied；
  // v1.24 open 准入下精确反馈直接放行（无单步额度/预算截断）；legacy-cap 保留旧共享额度与预算。
  let unlockedCount = 0
  let tokensNow = tokensOf(pool, active)
  const manualOnly: string[] = []
  const blockManual = (name: string): void => {
    if (!manualOnly.includes(name)) manualOnly.push(name)
    if (!blocked.some((b) => b.name === name && b.code === 'MANUAL_ONLY'))
      blocked.push({ name, code: 'MANUAL_ONLY' })
  }
  // v1.8 U-02：仅暂态阻断（STEP_CAP / BLOCKED_BY_MAX_ACTIVE / BLOCKED_BY_TOKEN_BUDGET）保留到下一步重评；
  // 其余已终结处理结果（不可用/未纳管/manual/denied/已激活/已解锁）移出队列。
  const nextQueue: string[] = []
  for (const n of dedupe(state.feedbackQueue)) {
    const rec = pool.byName.get(n)
    if (!rec || !rec.registered) {
      blocked.push({ name: n, code: 'NOT_REGISTERED' })
      continue
    }
    if (state.denied.has(n)) {
      blocked.push({ name: n, code: 'USER_DENIED' })
      continue
    }
    if (view?.denied.has(n)) {
      blocked.push({ name: n, code: 'WORKSPACE_DENIED' })
      continue
    }
    if (rec.availability !== null && !rec.availability.available) {
      blocked.push({ name: n, code: 'UNAVAILABLE' })
      continue
    }
    if (allowed !== null && !allowed.has(n)) {
      blocked.push({ name: n, code: 'WORKSPACE_SCOPE_BLOCKED' })
      continue
    }
    if (!inUniverse(n)) {
      blocked.push({ name: n, code: 'PRESET_SCOPE_BLOCKED' })
      continue
    }
    if (!isGovernedUnmanaged(rec, cfg)) {
      blocked.push({ name: n, code: 'UNMANAGED' })
      continue
    }
    if (
      isManualOnly(rec, cfg) ||
      (rec.manifestStatus === 'managed' && rec.manifest?.hints?.autoUnlock === false) ||
      !cfg.autoUnlock
    ) {
      blockManual(n)
      continue
    }
    if (active.has(n)) continue
    if (deactivated.has(n)) continue
    if (!openAdmission) {
      if (unlockedCount >= cfg.maxUnlockPerStep) {
        blocked.push({ name: n, code: 'STEP_CAP' })
        nextQueue.push(n)
        continue
      }
      if (active.size >= activeBudget) {
        blocked.push({ name: n, code: 'BLOCKED_BY_MAX_ACTIVE' })
        nextQueue.push(n)
        continue
      }
      if (tokensNow + (rec.tokens ?? 0) > tokenBudget) {
        blocked.push({ name: n, code: 'BLOCKED_BY_TOKEN_BUDGET' })
        nextQueue.push(n)
        continue
      }
    }
    active.add(n)
    tokensNow += rec.tokens ?? 0
    unlockedCount += 1
    feedbackActivated.add(n)
    structuralChanged = true
    reasons.push({ type: 'feedback_unlock', tool: n })
  }

  // [4] 候选打分
  let candidates: Candidate[] = []
  if (cfg.filterEnabled) {
    const scored = scoreCandidates(pool, cfg, input.texts, {
      allowed,
      denied: state.denied,
      workspaceDenied: view ? view.denied : new Set(),
      active,
      suspended,
      workspaceCustom: custom,
      presetUniverse: universe,
    })
    candidates = scored.candidates
    for (const m of scored.manualOnly) blockManual(m)
    for (const b of scored.blocked) blocked.push(b)
  } else {
    warnings.push('FILTER_DISABLED')
    blocked.push({ name: '*', code: 'FILTER_DISABLED' })
  }

  // [5] 冷却与自动解锁：[4] 候选始终评估（缓存优先只约束“不调用宿主”，不跳过解锁判定）；
  // 指纹是否变化由 [7] 的 fpAfter 与 appliedFingerprint 对比决定。
  const cd = state.cooldownRemaining
  let cooldownNext = openAdmission ? 0 : Math.max(0, cd - 1)
  // v1.24：open 准入下任务文本关键词/标签/工具名片段只生成候选建议（Decision.candidates / candidateHint），
  // 不自动写入 activeSet；真正需求由显式 activate 或隐藏调用反馈精确放行。
  if (!openAdmission) {
    for (const c of candidates) {
      if (!c.eligible) continue
      if (c.score < cfg.autoUnlockThreshold) continue
      if (!cfg.autoUnlock) break
      let code: BlockCode | null = null
      if (cd > 0) code = 'COOLDOWN'
      else if (unlockedCount >= cfg.maxUnlockPerStep) code = 'STEP_CAP'
      else if (active.size >= activeBudget) code = 'BLOCKED_BY_MAX_ACTIVE'
      else if (tokensNow + (pool.byName.get(c.name)?.tokens ?? 0) > tokenBudget)
        code = 'BLOCKED_BY_TOKEN_BUDGET'
      if (code) {
        blocked.push({ name: c.name, code })
        continue
      }
      active.add(c.name)
      tokensNow += pool.byName.get(c.name)?.tokens ?? 0
      unlockedCount += 1
      structuralChanged = true
      reasons.push({ type: 'auto_unlock', tool: c.name, score: c.score })
    }
    if (unlockedCount > 0) cooldownNext = cfg.unlockCooldownSteps
  }

  // [7] 归一化输出
  const finalNames = pool.names.filter((n) => active.has(n))
  const finalSet = new Set(finalNames)
  const fpAfter = computeFingerprint(pool, [...finalNames].sort(cmpStr))
  // v1.9：diff/changed 基于逻辑 activeSet（而非可能因降级滞后的 appliedNames），
  // 避免降级/应用失败期间每步重复判定 changed、重复审计 active_set_changed 与指纹抖动。
  const prevVisible = pool.names.filter((n) => state.activeSet.has(n))
  const diff = diffSet(prevVisible, finalNames)
  const changed = structuralChanged || diff.added.length > 0 || diff.removed.length > 0
  const finalTokens = tokensOf(pool, finalSet)
  // v1.11：overBudget 与有效预算口径一致；PTC 放宽模式下由实际工具数/Token 对照放宽后预算，
  // 不再因视图层按名义预算记录的 workspaceOverBudget 误报。
  const overBudget = openAdmission
    ? false
    : finalSet.size > activeBudget ||
      finalTokens > tokenBudget ||
      (state.workspaceOverBudget && !relax)
  if (!openAdmission && finalTokens > tokenBudget * cfg.tokenWarnRatio) warnings.push('TOKEN_WARN')

  const fpChanged = state.appliedFingerprint !== null && state.appliedFingerprint !== fpAfter
  const fingerprintChanges = state.fingerprintChanges + (fpChanged ? 1 : 0)
  const cacheHitStreak =
    state.appliedFingerprint !== null && state.appliedFingerprint === fpAfter
      ? state.cacheHitStreak + 1
      : 0

  const patch: SessionStatePatch = {
    baseSet,
    activeSet: finalSet,
    suspended,
    // 仅回写用户禁用集；工作空间硬禁止属于视图层，绝不沉淀进 state.denied（保持原因码与放宽语义独立）
    denied: new Set(userDenied),
    cooldownRemaining: cooldownNext,
    cacheHitStreak,
    fingerprintChanges,
    steps: state.steps + 1,
    lastStepKey: ctx.stepKey,
    needBaseResolve: false,
    basePoolVersion: pool.version,
    overBudget,
    appliedNames: finalNames,
    appliedFingerprint: fpAfter,
    promotedTools: new Set(state.promotedTools ?? []),
    feedbackActivated,
    effectiveToolBudget: openAdmission ? 0 : activeBudget,
    effectiveTokenBudget: openAdmission ? 0 : tokenBudget,
  }
  if (state.feedbackQueue.length > 0) patch.feedbackQueue = nextQueue
  if (manualActivated.size !== (state.manualActivated?.size ?? 0))
    patch.manualActivated = manualActivated
  const blockedCapped = blocked.slice(0, 20)
  if (changed || reasons.length > 0 || blockedCapped.length > 0) {
    patch.lastChange = {
      step: state.steps + 1,
      reasons: [...reasons],
      blocked: blockedCapped,
      at: ctx.now,
    }
  }

  return {
    nextState: patch,
    changed,
    nextFingerprint: fpAfter,
    diff,
    reasons,
    blocked: blockedCapped,
    candidateCount: candidates.length,
    candidates,
    tokenEstimate: finalTokens,
    manualOnly,
    warnings,
  }
}

/** 将 Decision.nextState 合并到新状态对象（不修改入参）。 */
export function applyDecision(state: SessionState, decision: Decision): SessionState {
  return { ...state, ...decision.nextState }
}

export type { WorkspaceView }
