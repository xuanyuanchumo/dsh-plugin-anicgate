/**
 * v1.30：工具解释（explain）纯函数域（从 gateway/core.ts 的 explain() 拆分）。
 * 输入配置、工具池快照、会话状态、有效工作空间视图与最近一步决策，输出 ToolExplain；
 * 不读写存储、不触发策略重算。baseCandidate 的 resolveBase 计算由核心完成并传入 `baseIncluded`。
 */
import type { ToolExplain } from '../contracts.js'
import type { Config } from '../config.js'
import type { Decision, PoolSnapshot, SessionState } from '../model/types.js'
import { isManualOnly, isProgressive } from '../pool/derive.js'
import type { WorkspaceView } from '../workspace/types.js'

export interface ToolExplainInput {
  cfg: Config
  pool: PoolSnapshot
  state: SessionState
  view: WorkspaceView | null
  decision: Decision | undefined
  toolName: string
  /** 工具是否在本次会话 resolveBase 的 baseSet 中（由核心按会话 universe/presetTools 预计算）。 */
  baseIncluded: boolean
}

/** v1.30：构建工具状态解释（面板/调试用），语义与 v1.29 完全一致。 */
export function buildToolExplain(input: ToolExplainInput): ToolExplain {
  const { cfg, pool, state, view, decision, toolName: name } = input
  const rec = pool.byName.get(name)
  const cand = decision?.candidates.find((c) => c.name === name)
  const inPool = rec !== undefined && rec.registered
  const managed = rec?.manifestStatus === 'managed'
  const inferred = inPool && !managed && isProgressive(cfg)
  const baseCandidate =
    input.baseIncluded ||
    state.promotedTools.has(name) ||
    cfg.baseTools.includes(name) ||
    rec?.manifest?.hints?.baseCandidate === true
  let stateLabel: ToolExplain['state']
  if (inPool && state.activeSet.has(name)) stateLabel = 'active'
  else if (inPool && state.suspended.has(name)) stateLabel = 'suspended'
  else if ((view?.denied.has(name) ?? false) || state.denied.has(name)) stateLabel = 'denied'
  else if (inPool) stateLabel = 'absent'
  else stateLabel = 'unknown'
  const explain: ToolExplain = {
    tool: name,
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
  const blocked = decision?.blocked.find((b) => b.name === name)
  if (blocked && !explain.blocked)
    explain.blocked = { code: blocked.code, hint: `最近一步被阻断：${blocked.code}` }
  if (view && view.mode === 'custom') {
    if (view.denied.has(name))
      explain.blocked = {
        code: 'WORKSPACE_DENIED',
        hint: '工作空间策略禁止（denied > scope > pinned）',
      }
    else if (!view.allowed.has(name))
      explain.blocked = { code: 'WORKSPACE_SCOPE_BLOCKED', hint: '不在工作空间 scope 允许范围内' }
  }
  if (stateLabel === 'active') explain.nextStepHint = '已激活，可直接调用。'
  else if (stateLabel === 'denied')
    explain.nextStepHint = '已被禁止：需在工作空间策略或手动解除禁止后才可用。'
  else if (stateLabel === 'suspended')
    explain.nextStepHint = '因暂不可用挂起，恢复后下一步自动回归。'
  else if (inPool) {
    const recNow = rec!
    if (cfg.unmanagedPolicy === 'deny' && !managed)
      explain.nextStepHint = '未纳管工具（deny 策略）：不会自动解锁，可在面板手动解锁。'
    else if (cfg.unmanagedPolicy === 'pass-through' && !managed)
      explain.nextStepHint = '未纳管工具（pass-through 策略）：保持可见，不参与自动筛选。'
    else if (isManualOnly(recNow, cfg))
      explain.nextStepHint = '仅手动解锁：请在面板解锁，或使用 gateway_tools 查询禁用以外的工具。'
    else if (!managed)
      explain.nextStepHint =
        '动态托管：可经 gateway_tools 搜索并激活，或消息命中推断标签/关键词后自动解锁。'
    else explain.nextStepHint = '下一步若消息命中标签/关键词将自动解锁，或在面板手动解锁。'
  } else explain.nextStepHint = '工具不在工具池（未注册或已卸载）。'
  return explain
}
