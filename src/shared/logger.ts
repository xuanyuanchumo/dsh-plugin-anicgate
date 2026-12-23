/**
 * v1.27：统一结构化日志（零依赖）。
 * - 级别：debug / info / warn / error；warn/error 始终可输出，info/debug 由宿主日志开关控制（默认仅环形缓冲可见）。
 * - 输出字段经 redactText 脱敏并限制长度；事件名经 safeToken 限定字符集。
 * - 同级别同事件滑动窗口限流（默认 60s 内最多 20 条），被抑制条数在下一次输出时附带。
 * - 自带 200 条环形缓冲，供 GET /api/tool-gateway/diagnostics 查询（无宿主 logger 时也可诊断）。
 */
import { redactText, safeToken } from './redact.js'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LogEntry {
  at: number
  level: LogLevel
  event: string
  fields?: Record<string, string | number | boolean>
  /** 上一个限流窗口内被抑制的同类日志条数。 */
  suppressed?: number
}

export interface LogSink {
  debug?: (msg: string) => void
  info?: (msg: string) => void
  warn?: (msg: string) => void
  error?: (msg: string) => void
}

export interface LogStats {
  emitted: number
  suppressed: number
  dropped: number
  byLevel: Record<LogLevel, number>
}

export interface GatewayLoggerOptions {
  sink?: LogSink
  now?: () => number
  /** info/debug 是否转发到宿主 logger（warn/error 始终转发）。 */
  infoEnabled?: () => boolean
  ringSize?: number
  throttleWindowMs?: number
  throttleMax?: number
}

const LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error']
const FIELD_VALUE_MAX = 120
const MAX_FIELDS = 12

function sanitizeFields(
  fields?: Record<string, unknown>,
): Record<string, string | number | boolean> | undefined {
  if (!fields) return undefined
  const out: Record<string, string | number | boolean> = {}
  let n = 0
  for (const [rawKey, rawValue] of Object.entries(fields)) {
    if (n >= MAX_FIELDS) break
    if (rawValue === undefined || rawValue === null) continue
    const key = safeToken(rawKey, 32)
    if (key.length === 0) continue
    if (typeof rawValue === 'number') {
      if (Number.isFinite(rawValue)) out[key] = Math.round(rawValue * 100) / 100
    } else if (typeof rawValue === 'boolean') {
      out[key] = rawValue
    } else {
      out[key] = redactText(rawValue, FIELD_VALUE_MAX)
    }
    n += 1
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function formatLine(entry: LogEntry): string {
  const base = `[dsh-plugin-anicgate] ${entry.level} ${entry.event}`
  const parts: string[] = []
  if (entry.fields) {
    for (const [k, v] of Object.entries(entry.fields)) {
      parts.push(`${k}=${typeof v === 'string' ? JSON.stringify(v) : String(v)}`)
    }
  }
  if (entry.suppressed && entry.suppressed > 0) parts.push(`suppressed=${entry.suppressed}`)
  return parts.length > 0 ? `${base} ${parts.join(' ')}` : base
}

export class GatewayLogger {
  private readonly sink?: LogSink
  private readonly now: () => number
  private readonly infoEnabled?: () => boolean
  private readonly ringMax: number
  private readonly throttleWindowMs: number
  private readonly throttleMax: number
  private readonly ring: LogEntry[] = []
  private readonly buckets = new Map<string, { start: number; count: number; suppressed: number }>()
  private emitted = 0
  private suppressed = 0
  private dropped = 0
  private byLevel: Record<LogLevel, number> = { debug: 0, info: 0, warn: 0, error: 0 }

  constructor(opts: GatewayLoggerOptions = {}) {
    this.sink = opts.sink
    this.now = opts.now ?? (() => Date.now())
    this.infoEnabled = opts.infoEnabled
    this.ringMax = Math.max(10, Math.min(2000, Math.floor(opts.ringSize ?? 200)))
    this.throttleWindowMs = Math.max(1000, opts.throttleWindowMs ?? 60_000)
    this.throttleMax = Math.max(1, Math.floor(opts.throttleMax ?? 20))
  }

  get sinked(): boolean {
    return Boolean(this.sink)
  }

  log(
    level: LogLevel,
    event: string,
    fields?: Record<string, unknown>,
    opts?: { throttleKey?: string },
  ): void {
    const now = this.now()
    const eventName = safeToken(event, 64) || 'event'
    const key = opts?.throttleKey
      ? `${level}:${safeToken(opts.throttleKey, 64)}`
      : `${level}:${eventName}`
    let bucket = this.buckets.get(key)
    if (!bucket || now - bucket.start >= this.throttleWindowMs) {
      // 跨窗口保留上一窗口被抑制条数，在下一条输出上附带，不形成静默丢弃。
      const carried = bucket?.suppressed ?? 0
      bucket = { start: now, count: 0, suppressed: carried }
      this.buckets.set(key, bucket)
    }
    if (bucket.count >= this.throttleMax) {
      bucket.suppressed += 1
      this.suppressed += 1
      return
    }
    bucket.count += 1
    const entry: LogEntry = { at: now, level, event: eventName }
    const clean = sanitizeFields(fields)
    if (clean) entry.fields = clean
    if (bucket.suppressed > 0) {
      entry.suppressed = bucket.suppressed
      bucket.suppressed = 0
    }
    this.ring.push(entry)
    if (this.ring.length > this.ringMax) {
      this.ring.shift()
      this.dropped += 1
    }
    this.emitted += 1
    this.byLevel[level] += 1
    if (this.sink && (level === 'warn' || level === 'error' || (this.infoEnabled?.() ?? false))) {
      try {
        const line = formatLine(entry)
        const fn =
          level === 'error'
            ? (this.sink.error ?? this.sink.warn ?? this.sink.info)
            : level === 'warn'
              ? (this.sink.warn ?? this.sink.info)
              : level === 'info'
                ? this.sink.info
                : this.sink.debug
        fn?.call(this.sink, line)
      } catch {
        // 宿主日志失败不得影响主流程
      }
    }
  }

  debug(event: string, fields?: Record<string, unknown>, opts?: { throttleKey?: string }): void {
    this.log('debug', event, fields, opts)
  }

  info(event: string, fields?: Record<string, unknown>, opts?: { throttleKey?: string }): void {
    this.log('info', event, fields, opts)
  }

  warn(event: string, fields?: Record<string, unknown>, opts?: { throttleKey?: string }): void {
    this.log('warn', event, fields, opts)
  }

  error(event: string, fields?: Record<string, unknown>, opts?: { throttleKey?: string }): void {
    this.log('error', event, fields, opts)
  }

  recent(limit = 100): LogEntry[] {
    const n = Math.max(1, Math.min(this.ringMax, Math.floor(limit)))
    return this.ring.slice(-n).map((e) => ({
      ...e,
      ...(e.fields ? { fields: { ...e.fields } } : {}),
    }))
  }

  stats(): LogStats {
    return {
      emitted: this.emitted,
      suppressed: this.suppressed,
      dropped: this.dropped,
      byLevel: { ...this.byLevel },
    }
  }

  levelSummary(): Record<LogLevel, number> {
    const out = { debug: 0, info: 0, warn: 0, error: 0 }
    for (const level of LEVELS) out[level] = this.byLevel[level]
    return out
  }
}
