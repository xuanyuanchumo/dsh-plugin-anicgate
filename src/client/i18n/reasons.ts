/**
 * 原因码 / 阻塞码 → 自然语言映射（集中维护，组件不得散落硬编码；括号保留原始码便于排障）。
 * 覆盖 BlockCode（04 §5）、WorkspaceConflictCode、ReasonType 与常见 GW-E-xxx。
 */
import { getLocale } from './dict.js'

interface Label {
  zh: string
  en: string
}

export const REASON_LABELS: Record<string, Label> = {
  // —— BlockCode ——
  NOT_REGISTERED: { zh: '工具未注册', en: 'Tool not registered' },
  NOT_ACTIVE: { zh: '未在会话可见集（未解锁）', en: 'Not active in this session' },
  UNAVAILABLE: { zh: '工具暂不可用', en: 'Tool unavailable' },
  USER_DENIED: { zh: '被用户禁用', en: 'Denied by user' },
  SUSPENDED: { zh: '挂起中', en: 'Suspended' },
  UNMANAGED: { zh: '未纳管工具', en: 'Unmanaged tool' },
  WORKSPACE_DENIED: { zh: '工作空间策略禁止', en: 'Denied by workspace policy' },
  WORKSPACE_SCOPE_BLOCKED: { zh: '不在工作空间允许范围', en: 'Outside workspace allowed scope' },
  PRESET_SCOPE_BLOCKED: {
    zh: '不在当前会话预设作用域',
    en: 'Outside current session preset scope',
  },
  PTC_BYPASS: {
    zh: 'PTC 投影直通，无需激活',
    en: 'PTC projection bypass; activation not required',
  },
  MANUAL_ONLY: { zh: '仅允许手动解锁', en: 'Manual unlock only' },
  STEP_CAP: { zh: '达到单步解锁上限', en: 'Per-step unlock cap reached' },
  COOLDOWN: { zh: '冷却中', en: 'In cooldown' },
  BLOCKED_BY_MAX_ACTIVE: { zh: '达到可见工具上限', en: 'Max active tools reached' },
  BLOCKED_BY_TOKEN_BUDGET: { zh: '达到 token 预算上限', en: 'Token budget reached' },
  AUTO_UNLOCK_DISABLED: { zh: '自动解锁已关闭', en: 'Auto-unlock disabled' },
  FILTER_DISABLED: { zh: '筛选未启用', en: 'Filter disabled' },
  // —— WorkspaceConflictCode ——
  WORKSPACE_PINNED_DENIED: { zh: '常驻与禁止冲突', en: 'Pinned and denied conflict' },
  WORKSPACE_PINNED_OUT_OF_SCOPE: { zh: '常驻工具在允许范围外', en: 'Pinned tool is out of scope' },
  WORKSPACE_PINNED_UNAVAILABLE: { zh: '常驻工具当前不可用', en: 'Pinned tool is unavailable' },
  WORKSPACE_PINNED_OVER_BUDGET: {
    zh: 'seed 超出预算（pinned 优先，不裁剪）',
    en: 'Seed over budget (pinned kept first)',
  },
  TOOL_NOT_IN_POOL: { zh: '工具不在工具池', en: 'Tool not in pool' },
  // —— ReasonType ——
  session_init: { zh: '会话初始化', en: 'Session initialized' },
  base_union: { zh: '基础集合并', en: 'Base set union' },
  base_restore: { zh: '基础集恢复', en: 'Base set restored' },
  auto_unlock: { zh: '自动解锁', en: 'Auto unlocked' },
  feedback_unlock: { zh: '反馈解锁', en: 'Feedback unlocked' },
  manual_unlock: { zh: '手动解锁', en: 'Manually unlocked' },
  manual_deny: { zh: '手动禁用', en: 'Manually denied' },
  manual_undeny: { zh: '取消禁用', en: 'Undenied' },
  suspended_unavailable: { zh: '不可用挂起', en: 'Suspended as unavailable' },
  tool_unregistered: { zh: '工具注销', en: 'Tool unregistered' },
  mode_switched: { zh: '模式切换', en: 'Mode switched' },
  restore: { zh: '恢复', en: 'Restored' },
  session_evicted: { zh: '会话被淘汰', en: 'Session evicted' },
  workspace_seed: { zh: '工作空间 seed', en: 'Workspace seed' },
  workspace_reconcile: { zh: '按工作空间策略收敛', en: 'Reconciled to workspace policy' },
  workspace_switch: { zh: '切换工作空间', en: 'Workspace switched' },
  unmanaged_reconcile: { zh: '未纳管工具收敛', en: 'Unmanaged tool reconciled' },
  preset_reconcile: { zh: '按会话预设作用域收敛', en: 'Reconciled to preset scope' },
  // —— GW-E-xxx（面板可见的常见错误） ——
  'GW-E-301': { zh: '工具在当前作用域不可见', en: 'Tool not visible in current scope' },
  'GW-E-302': { zh: '工具暂不可用', en: 'Tool unavailable' },
  'GW-E-303': { zh: '工具已被用户禁用', en: 'Tool denied by user' },
  'GW-E-304': { zh: '工具仅允许手动解锁', en: 'Tool is manual-only' },
  'GW-E-305': { zh: '工具不在池中', en: 'Tool not in pool' },
  'GW-E-306': { zh: '禁用集合已达上限', en: 'Denied limit reached' },
  'GW-E-307': { zh: '工具被工作空间策略禁止', en: 'Denied by workspace policy' },
  'GW-E-308': { zh: '工具不在工作空间允许范围', en: 'Outside workspace allowed scope' },
  'GW-E-309': { zh: '工作空间策略超出上限', en: 'Workspace policy limit reached' },
  'GW-E-401': {
    zh: '已达可见工具上限，请先禁用其他工具或调高上限',
    en: 'Max active tools reached',
  },
  'GW-E-402': { zh: '已达 token 预算上限', en: 'Token budget reached' },
  'GW-E-403': { zh: '已达单步解锁上限', en: 'Per-step unlock cap reached' },
  'GW-E-404': { zh: '工具处于冷却期', en: 'Tool in cooldown' },
  'GW-E-501': { zh: '策略计算异常', en: 'Policy evaluation failed' },
  'GW-E-502': { zh: '工具池重建失败', en: 'Pool rebuild failed' },
  'GW-E-503': { zh: '网关已降级', en: 'Gateway degraded' },
  'GW-E-504': { zh: '会话不存在或已失效', en: 'Session not found' },
  'GW-E-601': { zh: '请求或配置非法', en: 'Invalid request or config' },
  'GW-E-602': { zh: '请求体过大', en: 'Body too large' },
  'GW-E-603': { zh: '方法不允许', en: 'Method not allowed' },
  'GW-E-604': { zh: '网关服务暂不可用', en: 'Gateway service unavailable' },
  'GW-E-605': { zh: '配置版本冲突', en: 'Config revision conflict' },
  'GW-E-606': { zh: '请求来源不允许', en: 'Origin not allowed' },
  'GW-E-607': { zh: '请求过于频繁', en: 'Rate limited' },
  'GW-E-608': {
    zh: 'Content-Type 必须为 application/json',
    en: 'Content-Type must be application/json',
  },
  'GW-E-609': { zh: '工作空间版本冲突', en: 'Workspace revision conflict' },
  'GW-E-610': { zh: '工作空间策略不合法', en: 'Workspace policy invalid' },
  'GW-E-611': {
    zh: '无法写入存储目录，未保存任何更改',
    en: 'Workspace store degraded; nothing saved',
  },
  'GW-E-612': { zh: '工作空间索引不存在', en: 'Workspace index not found' },
}

/** 本地化原因码；已知码保留原始码：`冷却中（COOLDOWN）`；未知码原样返回。 */
export function reasonLabel(code: string): string {
  const label = REASON_LABELS[code]
  if (!label) return code
  const locale = getLocale()
  return `${locale === 'en' ? label.en : label.zh}（${code}）`
}

/** 仅本地化文本（不带原始码）。 */
export function reasonText(code: string): string {
  const label = REASON_LABELS[code]
  if (!label) return code
  return getLocale() === 'en' ? label.en : label.zh
}
