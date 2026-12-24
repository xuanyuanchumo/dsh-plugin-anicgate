/**
 * v1.32：HTTP 桥路由表与参数解析纯域（从 bridge/routes.ts 拆分）。
 * 承载路径常量、方法/上下文/响应类型、请求参数解析（limit/审计过滤/会话解析）、workspaces 前缀分发、
 * 20 条逻辑路由的 exact 组构建与查找表；不参与桥实例生命周期与网络监听。
 */
import type { IncomingMessage } from 'node:http'
import type { AuditQuery } from '../contracts.js'
import type {
  GatewayServiceFace,
  WorkspaceDetail,
  WorkspacePatch,
  WorkspaceResult,
  WorkspaceSummary,
} from './service.js'
import type { BridgeConfig } from './config.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { httpStatusOfCode, parseIfMatch, revisionEtag } from './http.js'

export const API_BASE = '/api/tool-gateway'
export const WORKSPACES_BASE = `${API_BASE}/workspaces`

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'

export interface BridgePersistenceInfo {
  supported: boolean
}

export interface BridgePersistenceResult {
  persisted: boolean
  reason?: 'unavailable' | 'failed'
}

/** v1.16：可选配置持久化适配器（index.ts 按宿主 configEditor 能力注入）。 */
export interface BridgePersistence {
  info(): BridgePersistenceInfo
  persist(nextConfig: Record<string, unknown>): Promise<BridgePersistenceResult>
}

export class BridgeError extends Error {
  constructor(
    readonly code: string,
    readonly status?: number,
    readonly headers?: Record<string, string>,
    /** v1.8：GW-E-601 配置校验错误路径等结构化细节（仅字段路径，不含用户输入值）。 */
    readonly errors?: string[],
  ) {
    super(code)
    this.name = 'BridgeError'
  }
}

export interface RouteContext {
  req: IncomingMessage
  url: URL
  service: GatewayServiceFace
  cfg: BridgeConfig
  body: unknown
  mode: Method
  persistence?: BridgePersistence
}

export interface Reply {
  data: unknown
  /** 显式 ETag；'' 表示不发送 ETag；undefined 表示按 data 自动计算（仅 GET）。 */
  etag?: string
}

export interface EndpointDef {
  write: boolean
  handle: (ctx: RouteContext) => Promise<Reply> | Reply
}

export interface ExactGroup {
  path: string
  methods: Partial<Record<Method, EndpointDef>>
}

// v1.20：工具名契约统一由 shared/tool-name 提供（支持宿主 camelCase，首字符小写）
const SESSION_INDEX_RE = /^s\d{1,9}$/
const POOL_STATES = new Set(['active', 'suspended', 'denied', 'absent', 'manual'])
const AUDIT_ACTORS = new Set(['policy', 'user', 'guard', 'system'])

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BridgeError('GW-E-601', 400)
  }
  return body as Record<string, unknown>
}

function parseToolName(raw: unknown): string {
  if (typeof raw !== 'string') throw new BridgeError('GW-E-601', 400)
  const tool = raw.trim()
  if (!TOOL_NAME_RE.test(tool)) throw new BridgeError('GW-E-601', 400)
  return tool
}

function parseLimit(url: URL, def: number, max: number): number {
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

function parseAuditFilters(url: URL): AuditQuery {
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

function resolveSession(service: GatewayServiceFace, raw: string | null): string | undefined {
  if (raw === null || raw === '') return undefined
  const index = raw.trim()
  if (!SESSION_INDEX_RE.test(index)) throw new BridgeError('GW-E-504', 404)
  if (typeof service.agentIdOfSessionIndex !== 'function') throw new BridgeError('GW-E-604', 503)
  const agentId = service.agentIdOfSessionIndex(index)
  if (!agentId) throw new BridgeError('GW-E-504', 404)
  return agentId
}

function sessionQuery(url: URL): string | null {
  const raw = url.searchParams.get('session')
  if (raw === null) return null
  const trimmed = raw.trim()
  return trimmed === '' ? null : trimmed
}

function makeManualHandler(kind: 'unlock' | 'deny' | 'undeny'): EndpointDef {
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

function workspaceSummaryOf(detail: WorkspaceDetail): WorkspaceSummary {
  return {
    index: detail.index,
    displayName: detail.displayName,
    pathTail: detail.pathTail,
    ...(detail.hostId !== undefined ? { hostId: detail.hostId } : {}),
    ...(detail.hostWorkspace !== undefined ? { hostWorkspace: detail.hostWorkspace } : {}),
    configured: detail.configured,
    mode: detail.mode,
    revision: detail.revision,
    sessionCount: detail.sessionCount,
    pinnedCount: detail.pinnedCount,
    deniedCount: detail.deniedCount,
    pendingSuggestions: detail.pendingSuggestions,
  }
}

export interface WorkspaceClass {
  kind: 'list' | 'detail' | 'suggestion' | 'preview'
  idx?: string
  allowed: Method[]
  write: boolean
}

export function classifyWorkspaces(pathname: string): WorkspaceClass | null {
  if (pathname === WORKSPACES_BASE || pathname === `${WORKSPACES_BASE}/`) {
    return { kind: 'list', allowed: ['GET'], write: false }
  }
  if (!pathname.startsWith(`${WORKSPACES_BASE}/`)) return null
  const rest = pathname.slice(WORKSPACES_BASE.length + 1)
  const m = /^(w\d{1,6})(\/suggestions|\/preview)?$/.exec(rest)
  if (!m) return null
  const idx = m[1] as string
  if (m[2] === '/suggestions') return { kind: 'suggestion', idx, allowed: ['POST'], write: true }
  if (m[2] === '/preview') return { kind: 'preview', idx, allowed: ['POST'], write: true }
  return { kind: 'detail', idx, allowed: ['GET', 'PUT', 'DELETE'], write: false }
}

export function allowHeader(allowed: Method[]): Record<string, string> {
  return { allow: allowed.join(', ') }
}

export async function handleWorkspaces(ws: WorkspaceClass, ctx: RouteContext): Promise<Reply> {
  const { service, body } = ctx
  if (ws.kind === 'list') {
    if (typeof service.listWorkspaces !== 'function') throw new BridgeError('GW-E-604', 503)
    const workspaces = service.listWorkspaces()
    let hostSync = { supported: false, synced: 0 }
    if (typeof service.hostWorkspaceStatus === 'function') {
      const st = service.hostWorkspaceStatus()
      hostSync = { supported: st.supported === true, synced: Math.max(0, Math.floor(st.synced)) }
    } else {
      hostSync = { supported: false, synced: workspaces.filter((w) => w.hostWorkspace).length }
    }
    return { data: { workspaces, hostSync } }
  }
  const idx = ws.idx as string
  if (ws.kind === 'detail') {
    if (ctx.mode === 'GET') {
      if (typeof service.getWorkspace !== 'function') throw new BridgeError('GW-E-604', 503)
      const detail = service.getWorkspace(idx)
      if (!detail) throw new BridgeError('GW-E-612', 404)
      return { data: detail, etag: revisionEtag(detail.revision) }
    }
    const ifMatch = parseIfMatch(ctx.req)
    if (ifMatch === null) throw new BridgeError('GW-E-601', 400)
    if (ctx.mode === 'PUT') {
      if (typeof service.putWorkspace !== 'function') throw new BridgeError('GW-E-604', 503)
      const patch = asObject(body)
      const result: WorkspaceResult = await service.putWorkspace(idx, patch as WorkspacePatch, {
        ifMatch,
      })
      if (!result.ok) throw new BridgeError(result.code ?? 'GW-E-604')
      const detail =
        result.detail ??
        (typeof service.getWorkspace === 'function' ? service.getWorkspace(idx) : null)
      if (!detail) throw new BridgeError('GW-E-612', 404)
      return { data: detail, etag: revisionEtag(detail.revision) }
    }
    // DELETE
    if (typeof service.deleteWorkspace !== 'function') throw new BridgeError('GW-E-604', 503)
    const result = await service.deleteWorkspace(idx, { ifMatch })
    if (!result.ok) throw new BridgeError(result.code ?? 'GW-E-604')
    if (result.detail) return { data: workspaceSummaryOf(result.detail), etag: '' }
    if (result.summary) return { data: result.summary, etag: '' }
    const found =
      typeof service.listWorkspaces === 'function'
        ? service.listWorkspaces().find((w) => w.index === idx)
        : undefined
    if (!found) throw new BridgeError('GW-E-612', 404)
    return { data: found, etag: '' }
  }
  if (ws.kind === 'preview') {
    // v1.8：A17 预览闭环 —— POST /workspaces/:idx/preview（纯计算，不落盘、无需 If-Match）
    if (typeof service.previewWorkspace !== 'function') throw new BridgeError('GW-E-604', 503)
    const patch = asObject(body)
    const result = service.previewWorkspace(idx, patch as WorkspacePatch)
    if (!result.ok) {
      const missing = result.message === 'workspace: not found'
      throw new BridgeError(
        missing ? 'GW-E-612' : 'GW-E-610',
        missing ? 404 : 400,
        undefined,
        result.message ? [result.message] : undefined,
      )
    }
    return { data: result.preview ?? null, etag: '' }
  }
  // POST /workspaces/:idx/suggestions
  if (typeof service.actWorkspaceSuggestion !== 'function') throw new BridgeError('GW-E-604', 503)
  const rec = asObject(body)
  const ifMatch = parseIfMatch(ctx.req)
  if (ifMatch === null) throw new BridgeError('GW-E-601', 400)
  const tool = typeof rec.tool === 'string' ? rec.tool.trim() : ''
  if (!tool || tool.length > 64) throw new BridgeError('GW-E-610', 400)
  if (rec.action !== 'accept' && rec.action !== 'dismiss') throw new BridgeError('GW-E-610', 400)
  const result = await service.actWorkspaceSuggestion(idx, tool, rec.action, { ifMatch })
  if (!result.ok) throw new BridgeError(result.code ?? 'GW-E-604')
  const detail =
    result.detail ?? (typeof service.getWorkspace === 'function' ? service.getWorkspace(idx) : null)
  if (!detail) throw new BridgeError('GW-E-612', 404)
  return { data: detail, etag: revisionEtag(detail.revision) }
}

export function buildExactGroups(): ExactGroup[] {
  const p = (tail: string): string => `${API_BASE}${tail}`
  return [
    {
      path: p('/status'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            const agentId = resolveSession(service, sessionQuery(url))
            return { data: service.status(agentId) }
          },
        },
      },
    },
    {
      path: p('/diagnostics'),
      methods: {
        GET: {
          write: false,
          handle: ({ service }) => {
            if (typeof service.diagnostics !== 'function') throw new BridgeError('GW-E-604', 503)
            return { data: service.diagnostics() }
          },
        },
      },
    },
    {
      path: p('/sessions'),
      methods: {
        GET: {
          write: false,
          handle: ({ service }) => ({ data: { sessions: service.status().sessions } }),
        },
      },
    },
    {
      path: p('/pool/plugins'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            if (typeof service.poolPlugins !== 'function') throw new BridgeError('GW-E-604', 503)
            const agentId = resolveSession(service, sessionQuery(url))
            return { data: service.poolPlugins(agentId) }
          },
        },
      },
    },
    {
      path: p('/pool'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            if (typeof service.poolEntries !== 'function') throw new BridgeError('GW-E-604', 503)
            const agentId = resolveSession(service, sessionQuery(url))
            let entries = service.poolEntries(agentId)
            const state = (url.searchParams.get('state') ?? '').trim()
            if (state !== '' && POOL_STATES.has(state))
              entries = entries.filter((e) => e.state === state)
            const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 100)
            if (q !== '') {
              entries = entries.filter((e) => {
                if (e.name.toLowerCase().includes(q)) return true
                if (e.pluginId && e.pluginId.toLowerCase().includes(q)) return true
                return e.tags.some((tag) => tag.toLowerCase().includes(q))
              })
            }
            return { data: entries.slice(0, parseLimit(url, 200, 500)) }
          },
        },
      },
    },
    {
      path: p('/explain'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            const session = sessionQuery(url)
            if (session === null) throw new BridgeError('GW-E-601', 400)
            const agentId = resolveSession(service, session) as string
            const tool = parseToolName(url.searchParams.get('tool') ?? '')
            const data = service.explain(agentId, tool)
            if (!data) throw new BridgeError('GW-E-504', 404)
            return { data }
          },
        },
      },
    },
    { path: p('/unlock'), methods: { POST: makeManualHandler('unlock') } },
    { path: p('/deny'), methods: { POST: makeManualHandler('deny') } },
    { path: p('/undeny'), methods: { POST: makeManualHandler('undeny') } },
    {
      path: p('/audit'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            const limit = parseLimit(url, 100, 500)
            const kindRaw = (url.searchParams.get('kind') ?? '').trim().slice(0, 64)
            if (typeof service.auditQuery === 'function') {
              const filter = parseAuditFilters(url)
              filter.limit = limit
              filter.order = 'desc'
              const result = service.auditQuery(filter)
              return { data: result.items }
            }
            if (typeof service.auditEvents !== 'function') throw new BridgeError('GW-E-604', 503)
            return { data: service.auditEvents(limit, kindRaw === '' ? undefined : kindRaw) }
          },
        },
      },
    },
    {
      path: p('/audit/query'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            if (typeof service.auditQuery !== 'function') throw new BridgeError('GW-E-604', 503)
            const filter = parseAuditFilters(url)
            if (filter.limit === undefined) filter.limit = 50
            if (filter.offset === undefined) filter.offset = 0
            if (filter.order === undefined) filter.order = 'desc'
            return { data: service.auditQuery(filter) }
          },
        },
      },
    },
    {
      path: p('/audit/export'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            if (typeof service.auditExport !== 'function') throw new BridgeError('GW-E-604', 503)
            const formatRaw = (url.searchParams.get('format') ?? 'json').trim().toLowerCase()
            if (formatRaw !== 'csv' && formatRaw !== 'json') throw new BridgeError('GW-E-601', 400)
            const filter = parseAuditFilters(url)
            delete filter.limit
            delete filter.offset
            if (filter.order === undefined) filter.order = 'desc'
            return { data: service.auditExport(formatRaw, filter), etag: '' }
          },
        },
      },
    },
    {
      path: p('/config'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, persistence }) => {
            if (typeof service.getConfig !== 'function') throw new BridgeError('GW-E-604', 503)
            const env = service.getConfig()
            return {
              data: {
                ...env,
                persistence: { supported: persistence?.info().supported === true },
              },
              etag: revisionEtag(env.revision),
            }
          },
        },
        PUT: {
          write: true,
          handle: async ({ service, body, req, persistence }) => {
            if (typeof service.updateConfig !== 'function') throw new BridgeError('GW-E-604', 503)
            const ifMatch = parseIfMatch(req)
            if (ifMatch === null) throw new BridgeError('GW-E-601', 400)
            const patch = asObject(body)
            const res = await service.updateConfig(patch, { ifMatch })
            if (!res.ok)
              throw new BridgeError(
                res.code ?? 'GW-E-601',
                httpStatusOfCode(res.code, 400),
                undefined,
                res.errors,
              )
            let warnings = res.warnings ? [...res.warnings] : []
            let persisted = false
            let reason: BridgePersistenceResult['reason']
            if (persistence) {
              try {
                const saved = await persistence.persist(res.config as Record<string, unknown>)
                persisted = saved.persisted === true
                if (!persisted) reason = saved.reason ?? 'failed'
              } catch {
                reason = 'failed'
              }
              // 官方热重载已完成时新实例会读取新的 storeDir，不再需要提示重启
              if (persisted) {
                warnings = warnings.filter((w) => w !== 'WORKSPACE_STORE_DIR_RESTART_REQUIRED')
              }
            } else {
              reason = 'unavailable'
            }
            return {
              data: {
                revision: res.revision,
                config: res.config,
                ...(warnings.length > 0 ? { warnings } : {}),
                persistence: {
                  supported: persistence?.info().supported === true,
                  persisted,
                  ...(reason ? { reason } : {}),
                },
              },
            }
          },
        },
      },
    },
  ]
}

export const EXACT_GROUPS: readonly ExactGroup[] = buildExactGroups()
export const EXACT_BY_PATH = new Map<string, ExactGroup>(EXACT_GROUPS.map((g) => [g.path, g]))
