/**
 * v1.30：隐藏调用守卫判定纯函数域（从 gateway/core.ts 的 hiddenCallVerdict 拆分）。
 * 输入配置/工具池/会话状态/有效工作空间视图，输出放行或阻断码与反馈队列动作；
 * 指标、审计与队列写入等副作用由网关核心执行，保证判定逻辑可独立测试与复用。
 * 原因优先级严格遵循 03 §3.1：
 * NOT_REGISTERED → UNAVAILABLE → USER_DENIED → WORKSPACE_DENIED → WORKSPACE_SCOPE_BLOCKED →
 * PRESET_SCOPE_BLOCKED → SUSPENDED → UNMANAGED → MANUAL_ONLY → NOT_ACTIVE。
 */
import type { BlockCode } from '../contracts.js'
import type { Config } from '../config.js'
import type { PoolSnapshot, SessionState } from '../model/types.js'
import { isAutoUnlockEligible, isGovernedUnmanaged, isManualOnly } from '../pool/derive.js'
import { effectiveFeedbackQueueLimit } from '../shared/limits.js'

export interface HiddenVerdictInput {
  cfg: Config
  effectiveMode: 'scope-restrict' | 'observe-only'
  pool: PoolSnapshot
  state: SessionState
  /** 会话 PTC 直通位（v1.23）。 */
  ptcBypass: boolean
  /** 宿主作用域/自有工具（own/include，免受 deny 约束，v1.21/v1.24）。 */
  hostExemptNames: ReadonlySet<string>
  toolName: string
  /** 有效工作空间视图为 custom 模式。 */
  custom: boolean
  viewDenied: ReadonlySet<string> | null
  viewAllowed: ReadonlySet<string> | null
  /** 工具是否在会话预设 universe 内（无预设过滤时恒为真）。 */
  inUniverse: boolean
}

export interface HiddenVerdict {
  allow: boolean
  /** 阻断码（allow=false 时存在）。 */
  code?: BlockCode
  /** 阻断来自 PTC 直通分支（用户/工作空间显式禁止），原因文案不同。 */
  bypass?: boolean
  /** NOT_ACTIVE 且满足自动解锁候选条件（纳管/可用/非挂起/非 manual/非禁止/非范围外）。 */
  enqueueable?: boolean
  /** 本次应写入 feedbackQueue（尚未在队列且队列未满）。 */
  enqueue?: boolean
  /** 调用前已在 feedbackQueue 中（用于原因文案）。 */
  alreadyQueued?: boolean
}

/** v1.30：纯函数守卫判定；不修改 state / 不写审计与指标。 */
export function computeHiddenCallVerdict(input: HiddenVerdictInput): HiddenVerdict {
  const { cfg, state, pool, toolName: name, custom } = input
  const rec = pool.byName.get(name)
  const passThrough = cfg.unmanagedPolicy === 'pass-through'
  const viewDenied = custom && input.viewDenied !== null && input.viewDenied.has(name)
  const viewOutOfScope = custom && input.viewAllowed !== null && !input.viewAllowed.has(name)

  // v1.23：PTC 投影会话直通，但显式用户禁用与工作空间策略仍需尊重。
  if (input.ptcBypass) {
    if (state.denied.has(name)) return { allow: false, code: 'USER_DENIED', bypass: true }
    if (viewDenied) return { allow: false, code: 'WORKSPACE_DENIED', bypass: true }
    if (viewOutOfScope) return { allow: false, code: 'WORKSPACE_SCOPE_BLOCKED', bypass: true }
    return { allow: true }
  }

  // 放行：活跃；observe-only（内部入口工具需先尊重用户/工作空间禁止与可用性）
  if (state.activeSet.has(name)) return { allow: true }
  if (input.effectiveMode === 'observe-only') return { allow: true }

  const isInternal = pool.internalNames.includes(name)
  let code: BlockCode
  if (rec && rec.registered) {
    if (rec.availability !== null && !rec.availability.available) code = 'UNAVAILABLE'
    else if (state.denied.has(name)) code = 'USER_DENIED'
    else if (viewDenied) code = 'WORKSPACE_DENIED'
    else if (viewOutOfScope) code = 'WORKSPACE_SCOPE_BLOCKED'
    else if (!input.inUniverse) code = 'PRESET_SCOPE_BLOCKED'
    else if (isInternal) return { allow: true }
    else if (passThrough && rec.manifestStatus !== 'managed') return { allow: true }
    else if (
      cfg.unmanagedPolicy !== 'deny' &&
      input.hostExemptNames.has(name) &&
      !isManualOnly(rec, cfg)
    )
      return { allow: true }
    else if (state.suspended.has(name)) code = 'SUSPENDED'
    else if (cfg.unmanagedPolicy === 'deny' && rec.manifestStatus !== 'managed') code = 'UNMANAGED'
    else if (isManualOnly(rec, cfg)) code = 'MANUAL_ONLY'
    else code = 'NOT_ACTIVE'
  } else {
    // 未注册或池溢出被忽略：pass-through 下按未纳管放行，但手动/工作空间禁止与范围仍生效
    if (state.denied.has(name)) code = 'USER_DENIED'
    else if (viewDenied) code = 'WORKSPACE_DENIED'
    else if (viewOutOfScope) code = 'WORKSPACE_SCOPE_BLOCKED'
    else if (!input.inUniverse) code = 'PRESET_SCOPE_BLOCKED'
    else if (isInternal) return { allow: true }
    else if (passThrough && !rec) return { allow: true }
    // 宿主 own/include 工具即使不在池快照中也由 DSH 直接向模型广告且不受 restrict 隐藏；
    // progressive 下放行以免告警可见工具无法调用，deny 策略仍按未纳管阻断。
    else if (cfg.unmanagedPolicy !== 'deny' && input.hostExemptNames.has(name))
      return { allow: true }
    else if (state.suspended.has(name)) code = 'SUSPENDED'
    else code = 'NOT_REGISTERED'
  }

  // 反馈队列只收「纳管、可用、非 suspended、非 deactivated、非 manual、非用户/工作空间禁止、非范围外」的候选
  // （12 表 feedbackQueue；防队列污染）。v1.41：显式 deactivate 的工具不得被反馈自动回填。
  const enqueueable =
    code === 'NOT_ACTIVE' &&
    rec !== undefined &&
    isGovernedUnmanaged(rec, cfg) &&
    isAutoUnlockEligible(rec, cfg) &&
    !state.suspended.has(name) &&
    !state.deactivated?.has(name) &&
    cfg.autoUnlock
  const alreadyQueued = state.feedbackQueue.includes(name)
  const enqueue =
    enqueueable &&
    !alreadyQueued &&
    state.feedbackQueue.length < effectiveFeedbackQueueLimit(pool.names.length)
  return { allow: false, code, enqueueable, enqueue, alreadyQueued }
}
