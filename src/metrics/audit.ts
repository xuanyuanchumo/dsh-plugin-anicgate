import type { AuditEvent } from '../contracts.js'

export interface AuditOptions {
  now: () => number
  maxEntries: () => number
  retentionDays: () => number
  onEvent?: (event: AuditEvent) => void
}

const SENSITIVE_KEYS = new Set(['path', 'canonical', 'key', 'workspaceKey', 'roots', 'raw'])

function sanitize(
  detail: Record<string, unknown> | undefined,
): Record<string, string | number | boolean> | undefined {
  if (!detail) return undefined
  const out: Record<string, string | number | boolean> = {}
  for (const [k, v] of Object.entries(detail)) {
    if (SENSITIVE_KEYS.has(k)) continue
    if (typeof v === 'string') out[k] = v.slice(0, 80)
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** 审计环形缓冲：有界（maxEntries）、按天过期（retentionDays）、敏感字段剥离。 */
export class AuditLog {
  private items: AuditEvent[] = []
  private dropped = 0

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
    return full
  }

  /** 最新在前；kind 可选前缀过滤。 */
  list(limit = 50, kind?: string): AuditEvent[] {
    const n = Number.isFinite(limit) ? Math.max(1, Math.min(500, Math.floor(limit))) : 50
    const filtered = kind
      ? this.items.filter(
          (e) => e.kind === kind || e.kind.startsWith(`${kind}.`) || e.kind.startsWith(`${kind}_`),
        )
      : this.items
    return filtered.slice(-n).reverse()
  }

  size(): number {
    return this.items.length
  }

  droppedCount(): number {
    return this.dropped
  }
}
