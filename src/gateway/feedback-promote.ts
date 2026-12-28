/**
 * v1.41：隐藏调用反馈即时放行纯函数域（从 core-policy 拆分，保持单文件 ≤500 行与职责内聚）。
 * 只做「是否可立即放行」判定与状态迁移，不直接调用宿主 restrict、审计或持久化。
 */
import type { Config } from '../config.js'
import type { PoolSnapshot, SessionState } from '../model/types.js'
import { isGovernedUnmanaged, isManualOnly } from '../pool/derive.js'
import type { WorkspaceView } from '../workspace/types.js'

export interface FeedbackPromoteInput {
  cfg: Config
  pool: PoolSnapshot
  state: SessionState
  toolName: string
  view: WorkspaceView | null
  inUniverse: boolean
}

export function canPromoteFeedbackNow(input: FeedbackPromoteInput): boolean {
  const { cfg, pool, state, toolName, view, inUniverse } = input
  if (!cfg.enabled || !cfg.autoUnlock) return false
  if (state.activeSet.has(toolName)) return false
  if (state.deactivated?.has(toolName) || state.denied.has(toolName)) return false
  if (state.suspended.has(toolName)) return false
  const rec = pool.byName.get(toolName)
  if (!rec || !rec.registered) return false
  if (rec.availability !== null && !rec.availability.available) return false
  if (!inUniverse || !isGovernedUnmanaged(rec, cfg)) return false
  if (isManualOnly(rec, cfg)) return false
  if (rec.manifestStatus === 'managed' && rec.manifest?.hints?.autoUnlock === false) return false
  if (view && view.mode === 'custom') {
    if (view.denied.has(toolName) || !view.allowed.has(toolName)) return false
  }
  return true
}

export function markFeedbackActivated(state: SessionState, toolName: string): void {
  state.activeSet.add(toolName)
  state.manualActivated?.delete(toolName)
  if (!state.feedbackActivated) state.feedbackActivated = new Set<string>()
  state.feedbackActivated.add(toolName)
}
