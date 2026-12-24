/** v1.34：审计页纯模型域（从 pages/Audit.ts 拆分）：时间范围、过滤参数与事件格式化。 */
import type { AuditEvent } from '../../types.js'

export const TIME_RANGES = ['all', '15m', '1h', '24h', '7d', '30d'] as const
export type TimeRange = (typeof TIME_RANGES)[number]
export const RANGE_MS: Record<Exclude<TimeRange, 'all'>, number> = {
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '24h': 24 * 60 * 60_000,
  '7d': 7 * 24 * 60 * 60_000,
  '30d': 30 * 24 * 60 * 60_000,
}
export const ACTORS = ['policy', 'user', 'guard', 'system'] as const
export type AuditActor = (typeof ACTORS)[number]

export interface Filters {
  kind: string
  tool: string
  actor: string
  workspace: string
  reasonCode: string
  q: string
  timeRange: TimeRange
}

export type FilterKey = keyof Filters

export function filterParams(f: Filters): URLSearchParams {
  const params = new URLSearchParams()
  if (f.kind.trim() !== '') params.set('kind', f.kind.trim())
  if (f.tool.trim() !== '') params.set('tool', f.tool.trim())
  if (f.actor !== '') params.set('actor', f.actor)
  if (f.workspace !== '') params.set('workspace', f.workspace)
  if (f.reasonCode !== '') params.set('reasonCode', f.reasonCode)
  if (f.q.trim() !== '') params.set('q', f.q.trim())
  if (f.timeRange !== 'all') params.set('since', String(Date.now() - RANGE_MS[f.timeRange]))
  return params
}

export function eventDetailText(ev: AuditEvent): string {
  if (!ev.detail) return '—'
  const entries = Object.entries(ev.detail)
  return entries.length > 0 ? entries.map(([k, v]) => `${k}=${String(v)}`).join(' ') : '—'
}

export function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString()
  } catch {
    return String(ts)
  }
}

export function formatIso(ts: number): string {
  try {
    return new Date(ts).toISOString()
  } catch {
    return String(ts)
  }
}
