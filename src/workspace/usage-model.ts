/**
 * v1.33：工作空间使用统计纯模型域（从 workspace/usage.ts 拆分）。
 * 承载日键/哈希键/抑制退避计算、自动拉取资格判定（11 §7.4 elig）、建议与结果类型、
 * 持久化行清洗（UsageRow/UsageDays）；不触碰文件系统与计时器。
 */
import type { WorkspaceProfile } from '../contracts.js'
import type { Config } from '../config.js'
import { sha256Hex } from '../cache/sha256.js'
import type { PoolSnapshot } from '../model/types.js'
import { dedupe } from '../util/text.js'
import { PROFILE_MAX_STRIKES, PROFILE_MAX_SUGGESTIONS } from '../shared/limits.js'
import type { WorkspaceView } from './types.js'

export const DAY_MS = 86_400_000
export const MAX_SESSIONS_PER_DAY = 512
export const MAX_TOOLS_PER_WORKSPACE_DAY = 2000
export const MAX_WORKSPACES_PER_DAY = 1024
export const MAX_SUGGESTIONS = PROFILE_MAX_SUGGESTIONS
export const MAX_STRIKES = PROFILE_MAX_STRIKES

export function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

export function hashKey(key: string): string {
  return sha256Hex(`tg1:ws\0${key}`).slice(0, 16)
}

/** 会话哈希：只落不可逆前缀，用于跨会话去重计数（不暴露 agent/session id）。 */
export function sessionHash(agentId: string): string {
  return sha256Hex(`tg1:session\0${agentId}`).slice(0, 16)
}

export function nextSuppress(
  prevStrikes: number,
  now: number,
  cooldownDays: number,
): { strikes: number; until: number } {
  const strikes = Math.min(MAX_STRIKES, prevStrikes + 1)
  const factor = Math.min(2 ** (strikes - 1), 4)
  return { strikes, until: now + factor * cooldownDays * DAY_MS }
}

export interface AutoPullEligibility {
  eligible: boolean
  reason?:
    | 'not-managed'
    | 'manual-policy'
    | 'destructive'
    | 'out-of-scope'
    | 'pinned'
    | 'suppressed'
    | 'auto-disabled'
    | 'unavailable'
}

/** 自动拉取资格判定（11 §7.4 elig()）。 */
export function eligibilityForAutoPull(
  name: string,
  view: WorkspaceView,
  prof: WorkspaceProfile,
  pool: PoolSnapshot,
  cfg: Config,
  now: number,
): AutoPullEligibility {
  if (!cfg.autoUnlock) return { eligible: false, reason: 'auto-disabled' }
  if (prof.mode !== 'custom') return { eligible: false, reason: 'not-managed' }
  const rec = pool.byName.get(name)
  if (!rec || !rec.registered) return { eligible: false, reason: 'not-managed' }
  if (rec.availability !== null && !rec.availability.available)
    return { eligible: false, reason: 'unavailable' }
  if (rec.manifestStatus !== 'managed' || rec.manifest === null)
    return { eligible: false, reason: 'not-managed' }
  if (rec.manifest.hints?.unlockPolicy === 'manual' || rec.manifest.hints?.autoUnlock === false)
    return { eligible: false, reason: 'manual-policy' }
  if (rec.manifest.hints?.baseCandidate === true || cfg.baseTools.includes(name))
    return { eligible: false, reason: 'pinned' }
  if (rec.tags.includes('destructive')) return { eligible: false, reason: 'destructive' }
  const allowed = view.allowed.has(name) && !view.denied.has(name)
  if (!allowed) return { eligible: false, reason: 'out-of-scope' }
  if (prof.pinned.some((p) => p.tool === name)) return { eligible: false, reason: 'pinned' }
  if (prof.suppressed.some((s) => s.tool === name && s.until > now))
    return { eligible: false, reason: 'suppressed' }
  return { eligible: true }
}

export interface SuggestionUpdate {
  tool: string
  calls: number
  sessions: number
}

export interface AutoPullOutcome {
  /** 新增建议（仅 suggest 模式）；auto 模式恒为空数组。 */
  suggestions: SuggestionUpdate[]
  promote: string | null
  /** v1.10：已有建议的窗口计数刷新（仅在非空时出现，保持旧返回值深比较兼容）。 */
  refreshed?: SuggestionUpdate[]
  /** v1.10：前提失效（工具删除/范围收紧/denied/pinned/manual/suppressed/低于阈值）被移除的建议。 */
  pruned?: string[]
}

export interface UsageRow {
  calls: number
  sessions: string[]
}

/** day → workspaceKeyHash → tool → row（v2：按工作空间隔离统计，避免跨空间污染自动拉取与面板窗口）。 */
export type UsageDays = Record<string, Record<string, Record<string, UsageRow>>>

export function sanitizeRow(row: unknown): UsageRow | null {
  if (typeof row !== 'object' || row === null) return null
  const r = row as { calls?: unknown; sessions?: unknown }
  if (typeof r.calls !== 'number' || !Number.isFinite(r.calls) || !Array.isArray(r.sessions))
    return null
  return {
    calls: Math.max(0, Math.floor(r.calls)),
    sessions: dedupe(
      r.sessions
        .filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 32)
        .map((s) => s.slice(0, 32)),
    ).slice(0, MAX_SESSIONS_PER_DAY),
  }
}

/**
 * 使用统计与自动拉取（12 A15）：
 * - 按工作空间哈希隔离；会话结束（agent/disposed）后评估，窗口内 calls/sessions 达阈值且 elig() 通过
 * - `suggest`：写入 profile.suggestions；`auto`：建议提升一个（受 maxPerWeek 与 maxPinnedTools 限制）
 * - `workspace-usage.json` best-effort：损坏直接重建，不影响策略；v1 旧文件仅继承 promotions（v1 日计数无空间归属）
 */
