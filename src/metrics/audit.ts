import type {
  AuditEvent,
  AuditExportResult,
  AuditQuery,
  AuditQueryFacets,
  AuditQueryResult,
  AuditQueryStats,
} from '../contracts.js'
import { redactText } from '../shared/redact.js'

export interface AuditOptions {
  now: () => number
  maxEntries: () => number
  retentionDays: () => number
  onEvent?: (event: AuditEvent) => void
  /** v1.25：审计数据集变化时通知 owner 防抖落盘。 */
  onChange?: () => void
}

const SENSITIVE_KEYS = new Set([
  'path',
  'canonical',
  'key',
  'workspaceKey',
  'roots',
  'raw',
  '__proto__',
  'constructor',
  'prototype',
])
const MAX_DETAIL_KEYS = 32
const MAX_QUERY_LIMIT = 500
const MAX_EXPORT_EVENTS = 5000
const MAX_FACET_VALUES = 40

function sanitize(
  detail: Record<string, unknown> | undefined,
): Record<string, string | number | boolean> | undefined {
  if (!detail) return undefined
  const out: Record<string, string | number | boolean> = {}
  let count = 0
  for (const [k, v] of Object.entries(detail)) {
    if (count >= MAX_DETAIL_KEYS) break
    if (k.length === 0 || k.length > 64 || SENSITIVE_KEYS.has(k)) continue
    if (typeof v === 'string') {
      // v1.27：自由文本值（如 error/detail/reason）统一脱敏绝对路径与凭据片段后再截断。
      out[k] = redactText(v, 80)
      count += 1
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v
      count += 1
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function cloneEvent(e: AuditEvent): AuditEvent {
  const detail = sanitize(e.detail as Record<string, unknown> | undefined)
  return {
    ts: e.ts,
    kind: e.kind,
    actor: e.actor,
    ...(e.tool !== undefined ? { tool: e.tool } : {}),
    ...(e.reasonCode !== undefined ? { reasonCode: e.reasonCode } : {}),
    ...(e.workspace !== undefined ? { workspace: e.workspace } : {}),
    ...(detail !== undefined ? { detail } : {}),
  }
}

function normText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const s = value.trim().slice(0, max)
  return s.length > 0 ? s : undefined
}

function normInt(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.max(min, Math.min(max, Math.floor(value)))
}

function eventSearchBlob(e: AuditEvent): string {
  const detail = e.detail ? JSON.stringify(e.detail) : ''
  return `${e.kind} ${e.actor} ${e.tool ?? ''} ${e.reasonCode ?? ''} ${e.workspace ?? ''} ${detail}`.toLowerCase()
}

function matchEvent(e: AuditEvent, filter: AuditQuery): boolean {
  const kind = normText(filter.kind, 64)
  if (kind) {
    const k = kind.toLowerCase()
    const ek = e.kind.toLowerCase()
    const separator = k.endsWith('.') || k.endsWith('_')
    const hit = separator
      ? ek.startsWith(k)
      : ek === k || ek.startsWith(`${k}.`) || ek.startsWith(`${k}_`)
    if (!hit) return false
  }
  const tool = normText(filter.tool, 64)
  if (tool && (e.tool ?? '').toLowerCase() !== tool.toLowerCase()) return false
  const actor = normText(filter.actor, 16)
  if (actor && e.actor !== actor) return false
  const workspace = normText(filter.workspace, 64)
  if (workspace && (e.workspace ?? '').toLowerCase() !== workspace.toLowerCase()) return false
  const reasonCode = normText(filter.reasonCode, 64)
  if (reasonCode && (e.reasonCode ?? '').toLowerCase() !== reasonCode.toLowerCase()) return false
  const q = normText(filter.q, 128)
  if (q && !eventSearchBlob(e).includes(q.toLowerCase())) return false
  const since = normInt(filter.since, -8_640_000_000_000_000, 8_640_000_000_000_000)
  if (since !== undefined && e.ts < since) return false
  const until = normInt(filter.until, -8_640_000_000_000_000, 8_640_000_000_000_000)
  if (until !== undefined && e.ts > until) return false
  return true
}

function buildFacets(items: readonly AuditEvent[]): AuditQueryFacets {
  const count = (
    pick: (e: AuditEvent) => string | undefined,
  ): Array<{ value: string; count: number }> => {
    const map = new Map<string, number>()
    for (const e of items) {
      const v = pick(e)
      if (!v) continue
      map.set(v, (map.get(v) ?? 0) + 1)
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_FACET_VALUES)
      .map(([value, n]) => ({ value: value.slice(0, 64), count: n }))
  }
  return {
    kinds: count((e) => e.kind),
    actors: count((e) => e.actor),
    workspaces: count((e) => e.workspace),
    tools: count((e) => e.tool),
    reasonCodes: count((e) => e.reasonCode),
  }
}

/** CSV 单元转义：RFC 4180 引号转义 + 电子表格公式注入防护（= + - @ 及制表/回车前导加 '）。 */
export function csvSafeCell(value: unknown): string {
  let text =
    value === null || value === undefined
      ? ''
      : typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
          ? String(value)
          : (JSON.stringify(value) ?? '')
  text = text.replace(/\0/g, '')
  if (/^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`
  return text
}

function formatStamp(now: number): string {
  try {
    return new Date(now)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z')
      .replace('T', '-')
  } catch {
    return 'unknown'
  }
}

function cloneFacets(f: AuditQueryFacets): AuditQueryFacets {
  return {
    kinds: f.kinds.map((x) => ({ ...x })),
    actors: f.actors.map((x) => ({ ...x })),
    workspaces: f.workspaces.map((x) => ({ ...x })),
    tools: f.tools.map((x) => ({ ...x })),
    reasonCodes: f.reasonCodes.map((x) => ({ ...x })),
  }
}

/** 审计环形缓冲：有界（maxEntries）、按天过期（retentionDays）、敏感字段剥离、查询/分面/导出。 */
export class AuditLog {
  private items: AuditEvent[] = []
  private dropped = 0
  private revision = 0
  private facetsCache: { revision: number; facets: AuditQueryFacets } | null = null

  constructor(private readonly opts: AuditOptions) {}

  push(event: Omit<AuditEvent, 'ts'> & { ts?: number }): AuditEvent {
    const full: AuditEvent = {
      ts: event.ts ?? this.opts.now(),
      kind: event.kind,
      actor: event.actor,
      ...(event.tool !== undefined ? { tool: event.tool } : {}),
      ...(event.reasonCode !== undefined ? { reasonCode: event.reasonCode } : {}),
      ...(event.workspace !== undefined ? { workspace: event.workspace } : {}),
      ...(event.detail !== undefined
        ? { detail: sanitize(event.detail as Record<string, unknown>) }
        : {}),
    }
    if (full.detail === undefined) delete full.detail
    this.items.push(full)
    this.revision += 1
    this.facetsCache = null
    const cutoff = this.opts.now() - this.opts.retentionDays() * 86_400_000
    while (this.items.length > 0 && this.items[0]!.ts < cutoff) {
      this.items.shift()
      this.dropped += 1
    }
    const max = this.opts.maxEntries()
    while (this.items.length > max) {
      this.items.shift()
      this.dropped += 1
    }
    try {
      this.opts.onEvent?.(full)
    } catch {
      // 日志出口异常不影响主流程
    }
    try {
      this.opts.onChange?.()
    } catch {
      // 持久化调度异常不影响主流程
    }
    return full
  }

  /** v1.25：从持久化状态恢复审计环形缓冲（重新按当前留存策略收敛，不触发 onChange）。 */
  restore(events: readonly AuditEvent[]): number {
    const cutoff = this.opts.now() - this.opts.retentionDays() * 86_400_000
    const max = this.opts.maxEntries()
    const seen = new Set<string>()
    const restored: AuditEvent[] = []
    for (const e of events) {
      if (!e || typeof e.ts !== 'number' || !Number.isFinite(e.ts) || e.ts < cutoff) continue
      const clean = cloneEvent(e)
      const key = `${clean.ts}|${clean.kind}|${clean.actor}|${clean.tool ?? ''}|${clean.reasonCode ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      restored.push(clean)
    }
    restored.sort((a, b) => a.ts - b.ts)
    this.items = restored.slice(-max)
    this.revision += 1
    this.facetsCache = null
    return this.items.length
  }

  /** v1.25：导出全部审计事件副本（用于持久化）。 */
  allEvents(): AuditEvent[] {
    return this.items.map(cloneEvent)
  }

  /** 最新在前；kind 可选前缀过滤（向后兼容 v1.16 及更早）。 */
  list(limit = 50, kind?: string): AuditEvent[] {
    return this.query({ limit, ...(kind !== undefined ? { kind } : {}) }).items
  }

  private filtered(filter: AuditQuery): AuditEvent[] {
    const matched: AuditEvent[] = []
    for (const e of this.items) if (matchEvent(e, filter)) matched.push(e)
    if ((filter.order ?? 'desc') === 'desc') matched.reverse()
    return matched
  }

  private stats(matched: number): AuditQueryStats {
    return {
      stored: this.items.length,
      matched,
      dropped: this.dropped,
      retentionDays: this.opts.retentionDays(),
      maxEntries: this.opts.maxEntries(),
    }
  }

  /** v1.17：服务端过滤/分页/统计/分面；分页上限 500，offset 上限 1e6。 */
  query(filter: AuditQuery = {}): AuditQueryResult {
    const limit = normInt(filter.limit, 1, MAX_QUERY_LIMIT) ?? 50
    const offset = normInt(filter.offset, 0, 1_000_000) ?? 0
    const matched = this.filtered(filter)
    const page = matched.slice(offset, offset + limit).map(cloneEvent)
    return {
      items: page,
      total: matched.length,
      offset,
      limit,
      stats: this.stats(matched.length),
      facets: cloneFacets(this.facets()),
    }
  }

  /** v1.26：分面仅随审计事件集合变化，按 revision 缓存避免每次面板轮询重扫全量事件。 */
  private facets(): AuditQueryFacets {
    if (this.facetsCache?.revision === this.revision) return this.facetsCache.facets
    const facets = buildFacets(this.items)
    this.facetsCache = { revision: this.revision, facets }
    return facets
  }

  /** v1.17：有界导出（最多 5000 条，最新在前），CSV 已做公式注入防护与引号转义。 */
  exportAudit(format: 'csv' | 'json', filter: AuditQuery = {}): AuditExportResult {
    const matched = this.filtered({ ...filter, offset: 0, limit: MAX_EXPORT_EVENTS })
    const exported = Math.min(matched.length, MAX_EXPORT_EVENTS)
    const events = matched.slice(0, exported).map(cloneEvent)
    const now = this.opts.now()
    const truncated = matched.length > exported
    let content: string
    if (format === 'csv') {
      const header = ['ts', 'time', 'kind', 'actor', 'tool', 'reasonCode', 'workspace', 'detail']
      const lines = [header.join(',')]
      for (const e of events) {
        let time = ''
        try {
          time = new Date(e.ts).toISOString()
        } catch {
          time = ''
        }
        lines.push(
          [
            csvSafeCell(e.ts),
            csvSafeCell(time),
            csvSafeCell(e.kind),
            csvSafeCell(e.actor),
            csvSafeCell(e.tool ?? ''),
            csvSafeCell(e.reasonCode ?? ''),
            csvSafeCell(e.workspace ?? ''),
            csvSafeCell(e.detail ? JSON.stringify(e.detail) : ''),
          ].join(','),
        )
      }
      content = lines.join('\r\n') + '\r\n'
    } else {
      content = JSON.stringify(
        {
          exportedAt: new Date(now).toISOString(),
          total: matched.length,
          exported,
          truncated,
          events,
        },
        null,
        2,
      )
    }
    return {
      format,
      filename: `anicgate-audit-${formatStamp(now)}.${format}`,
      mime: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
      content,
      total: matched.length,
      exported,
      truncated,
    }
  }

  size(): number {
    return this.items.length
  }

  droppedCount(): number {
    return this.dropped
  }
}
