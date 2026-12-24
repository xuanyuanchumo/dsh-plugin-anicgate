/**
 * v1.33：HTTP 桥请求参数解析纯域（从 bridge/route-table.ts 拆分）。
 * 承载工具名/limit/审计过滤/会话索引解析、手动 unlock/deny/undeny 端点工厂；
 * 只做白名单校验与错误码抛出（GW-E-601/GW-E-504/GW-E-604），不访问宿主服务状态。
 */
import type { AuditQuery } from '../contracts.js'
import type { GatewayServiceFace } from './service.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { BridgeError, type EndpointDef } from './route-types.js'

// v1.20：工具名契约统一由 shared/tool-name 提供（支持宿主 camelCase，首字符小写）
const SESSION_INDEX_RE = /^s\d{1,9}$/
export const POOL_STATES = new Set(['active', 'suspended', 'denied', 'absent', 'manual'])
const AUDIT_ACTORS = new Set(['policy', 'user', 'guard', 'system'])

export function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BridgeError('GW-E-601', 400)
  }
  return body as Record<string, unknown>
}

export function parseToolName(raw: unknown): string {
  if (typeof raw !== 'string') throw new BridgeError('GW-E-601', 400)
  const tool = raw.trim()
  if (!TOOL_NAME_RE.test(tool)) throw new BridgeError('GW-E-601', 400)
  return tool
}

export function parseLimit(url: URL, def: number, max: number): number {
  const raw = url.searchParams.get('limit')
  if (raw === null || raw.trim() === '') return def
  const n = Number(raw)
  if (!Number.isFinite(n)) return def
  return Math.min(max, Math.max(1, Math.floor(n)))
}

function parseFiniteInt(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === '') return undefined
  const n = Number(raw)
  if (!Number.isFinite(n)) return undefined
  return Math.floor(n)
}

export function parseAuditFilters(url: URL): AuditQuery {
  const text = (key: string, max: number): string | undefined => {
    const raw = url.searchParams.get(key)
    if (raw === null) return undefined
    const s = raw.trim().slice(0, max)
    return s.length > 0 ? s : undefined
  }
  const query: AuditQuery = {}
  const kind = text('kind', 64)
  if (kind) query.kind = kind
  const tool = text('tool', 64)
  if (tool) query.tool = tool
  const actor = text('actor', 16)
  if (actor && AUDIT_ACTORS.has(actor)) query.actor = actor as AuditQuery['actor']
  const workspace = text('workspace', 64)
  if (workspace) query.workspace = workspace
  const reasonCode = text('reasonCode', 64)
  if (reasonCode) query.reasonCode = reasonCode
  const q = text('q', 128)
  if (q) query.q = q
  const since = parseFiniteInt(url.searchParams.get('since'))
  if (since !== undefined) query.since = since
  const until = parseFiniteInt(url.searchParams.get('until'))
  if (until !== undefined) query.until = until
  const offset = parseFiniteInt(url.searchParams.get('offset'))
  if (offset !== undefined && offset >= 0) query.offset = Math.min(offset, 1_000_000)
  const limit = parseFiniteInt(url.searchParams.get('limit'))
  if (limit !== undefined) query.limit = Math.min(500, Math.max(1, limit))
  const order = text('order', 8)
  if (order === 'asc' || order === 'desc') query.order = order
  return query
}

export function resolveSession(
  service: GatewayServiceFace,
  raw: string | null,
): string | undefined {
  if (raw === null || raw === '') return undefined
  const index = raw.trim()
  if (!SESSION_INDEX_RE.test(index)) throw new BridgeError('GW-E-504', 404)
  if (typeof service.agentIdOfSessionIndex !== 'function') throw new BridgeError('GW-E-604', 503)
  const agentId = service.agentIdOfSessionIndex(index)
  if (!agentId) throw new BridgeError('GW-E-504', 404)
  return agentId
}

export function sessionQuery(url: URL): string | null {
  const raw = url.searchParams.get('session')
  if (raw === null) return null
  const trimmed = raw.trim()
  return trimmed === '' ? null : trimmed
}

export function makeManualHandler(kind: 'unlock' | 'deny' | 'undeny'): EndpointDef {
  return {
    write: true,
    handle: ({ service, body }) => {
      const rec = asObject(body)
      const tool = parseToolName(rec.tool)
      let session: string | null = null
      if (rec.session !== undefined && rec.session !== null) {
        if (typeof rec.session !== 'string') throw new BridgeError('GW-E-601', 400)
        session = rec.session.trim() === '' ? null : rec.session.trim()
      }
      const agentId = resolveSession(service, session)
      const fn = service[kind]
      if (typeof fn !== 'function') throw new BridgeError('GW-E-604', 503)
      return { data: fn.call(service, agentId, tool) }
    },
  }
}
