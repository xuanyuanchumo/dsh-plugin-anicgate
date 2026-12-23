/**
 * 面板 HTTP 桥：20 条逻辑路由（13 条 exact 注册 + 1 条 workspaces 前缀分发；config 的 GET/PUT 共用 exact）。
 * 路由注册强制单对象签名 `webServer.register({ kind, path, handler })`；仅当宿主提供 webServer 时注册。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import type { AuditQuery } from '../contracts.js'
import type {
  GatewayServiceFace,
  WorkspaceDetail,
  WorkspacePatch,
  WorkspaceResult,
  WorkspaceSummary,
} from './service.js'
import { normalizeBridgeConfig, type BridgeConfig } from './config.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import {
  DESKTOP_MARKER,
  TokenBucket,
  headerOf,
  httpStatusOfCode,
  isAllowedHost,
  isLoopback,
  isSameOrigin,
  parseIfMatch,
  readJsonBody,
  revisionEtag,
  sendError,
  sendOk,
  sendRaw,
  securityHeaders,
} from './http.js'

export const API_BASE = '/api/tool-gateway'
export const WORKSPACES_BASE = `${API_BASE}/workspaces`

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'

export { DEFAULT_BRIDGE_CONFIG, normalizeBridgeConfig, type BridgeConfig } from './config.js'

/** 宿主 webServer 路由对象（DSH WebRoute 的兼容子集）。 */
export interface WebRoute {
  kind: 'exact' | 'prefix'
  path: string
  auth: 'anonymous'
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void> | void
}

export interface WebServerFace {
  register?: (route: WebRoute) => () => void
}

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

export interface BridgeDeps {
  getService: () => GatewayServiceFace | null | undefined
  config: BridgeConfig
  /** 可选动态配置源：面板 PUT /config 后在不重挂路由的前提下同步超时/限流阈值。 */
  getConfig?: () => BridgeConfig
  /** 可选官方配置持久化能力；缺失时 PUT /config 仅运行时生效并明确回报。 */
  persistence?: BridgePersistence
  now?: () => number
  /** v1.27：所有错误响应回调（用于指标/日志；回调异常被吞掉，不影响响应）。 */
  onHttpError?: (info: {
    rid: string
    method: string
    path: string
    status: number
    code: string
    err?: unknown
  }) => void
}

class BridgeError extends Error {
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

interface RouteContext {
  req: IncomingMessage
  url: URL
  service: GatewayServiceFace
  cfg: BridgeConfig
  body: unknown
  mode: Method
  persistence?: BridgePersistence
}

interface Reply {
  data: unknown
  /** 显式 ETag；'' 表示不发送 ETag；undefined 表示按 data 自动计算（仅 GET）。 */
  etag?: string
}

interface EndpointDef {
  write: boolean
  handle: (ctx: RouteContext) => Promise<Reply> | Reply
}

interface ExactGroup {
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

interface WorkspaceClass {
  kind: 'list' | 'detail' | 'suggestion' | 'preview'
  idx?: string
  allowed: Method[]
  write: boolean
}

function classifyWorkspaces(pathname: string): WorkspaceClass | null {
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

function allowHeader(allowed: Method[]): Record<string, string> {
  return { allow: allowed.join(', ') }
}

async function handleWorkspaces(ws: WorkspaceClass, ctx: RouteContext): Promise<Reply> {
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

function buildExactGroups(): ExactGroup[] {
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

const EXACT_GROUPS: readonly ExactGroup[] = buildExactGroups()
const EXACT_BY_PATH = new Map<string, ExactGroup>(EXACT_GROUPS.map((g) => [g.path, g]))

/** v1.27：全部对外路由注册清单：13 条 exact 注册 + 1 条 workspaces 前缀（共 20 条逻辑路由）。 */
export function bridgeRoutes(
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
): WebRoute[] {
  const routes: WebRoute[] = EXACT_GROUPS.map((g) => ({
    kind: 'exact' as const,
    path: g.path,
    auth: 'anonymous' as const,
    handler: handle,
  }))
  routes.push({ kind: 'prefix', path: WORKSPACES_BASE, auth: 'anonymous', handler: handle })
  return routes
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new BridgeError('GW-E-604', 503)), Math.max(1, timeoutMs))
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

export interface Bridge {
  config: BridgeConfig
  limiter: TokenBucket
  readLimiter: TokenBucket
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>
  routes: WebRoute[]
}

/** 创建 HTTP 桥（纯函数式装配，不依赖 Cordis，便于单测）。 */
export function createBridge(deps: BridgeDeps): Bridge {
  let cfg = normalizeBridgeConfig(deps.config)
  let limiter = new TokenBucket(cfg.writeRatePerSec, cfg.writeRateBurst, deps.now)
  let readLimiter = new TokenBucket(cfg.readRatePerSec, cfg.readRateBurst, deps.now)

  const syncConfig = (): BridgeConfig => {
    if (!deps.getConfig) return cfg
    const next = normalizeBridgeConfig(deps.getConfig())
    if (
      next.writeRatePerSec !== cfg.writeRatePerSec ||
      next.writeRateBurst !== cfg.writeRateBurst
    ) {
      limiter = new TokenBucket(next.writeRatePerSec, next.writeRateBurst, deps.now)
    }
    if (next.readRatePerSec !== cfg.readRatePerSec || next.readRateBurst !== cfg.readRateBurst) {
      readLimiter = new TokenBucket(next.readRatePerSec, next.readRateBurst, deps.now)
    }
    cfg = next
    return cfg
  }

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const cfg = syncConfig()
    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      sendError(res, 'GW-E-601', 400)
      return
    }
    const methodRaw = (req.method ?? 'GET').toUpperCase() as Method
    const pathname = url.pathname
    const rid = randomBytes(4).toString('hex')
    try {
      res.setHeader('x-request-id', rid)
    } catch {
      // 某些响应实现不支持 setHeader 时忽略
    }
    const fail = (
      code: string,
      status?: number,
      headers?: Record<string, string>,
      errors?: string[],
      err?: unknown,
    ): void => {
      const st = status ?? httpStatusOfCode(code, 500)
      try {
        deps.onHttpError?.({
          rid,
          method: methodRaw,
          path: pathname.slice(0, 96),
          status: st,
          code,
          ...(err !== undefined ? { err } : {}),
        })
      } catch {
        // 观测回调不得影响响应
      }
      sendError(res, code, st, headers, errors)
    }

    if (!isLoopback(req) || !isAllowedHost(req)) {
      fail('GW-E-606', 403)
      return
    }
    // v1.8：面板桥热禁用 —— PUT /config 将 bridge.enabled 置 false 后立即停止服务
    if (!cfg.enabled) {
      fail('GW-E-604', 503)
      return
    }

    // 路径分组
    let exact: ExactGroup | undefined = EXACT_BY_PATH.get(pathname)
    let ws: WorkspaceClass | null = null
    let isWorkspaces = false
    if (!exact && (pathname === WORKSPACES_BASE || pathname.startsWith(`${WORKSPACES_BASE}/`))) {
      isWorkspaces = true
      ws = classifyWorkspaces(pathname)
    }
    if (!exact && !isWorkspaces) {
      fail('GW-E-604', 404)
      return
    }
    if (isWorkspaces && !ws) {
      fail('GW-E-612', 404)
      return
    }
    const allowed: Method[] = exact
      ? (Object.keys(exact.methods) as Method[])
      : (ws as WorkspaceClass).allowed
    if (!allowed.includes(methodRaw)) {
      fail('GW-E-603', 405, allowHeader(allowed))
      return
    }
    const endpoint: EndpointDef | undefined = exact ? exact.methods[methodRaw] : undefined
    // 工作空间前缀路由按方法区分：PUT/DELETE 是写操作（同源 + 限流），GET 只读
    const write = exact
      ? endpoint?.write === true
      : ws
        ? ws.kind === 'suggestion' ||
          ws.kind === 'preview' ||
          (ws.kind === 'detail' && methodRaw !== 'GET')
        : false
    if (!isSameOrigin(req, write)) {
      fail('GW-E-606', 403)
      return
    }
    if (write && (methodRaw === 'POST' || methodRaw === 'PUT')) {
      const contentType = (headerOf(req, 'content-type') ?? '').toLowerCase()
      if (!/^application\/json(?:\s*;|$)/.test(contentType)) {
        fail('GW-E-608', 415)
        return
      }
    }
    // 写路由用 write limiter，读路由用 read limiter（独立令牌桶；429 均返回 GW-E-607 + Retry-After）
    const bucket = (write ? limiter : readLimiter).take()
    if (!bucket.ok) {
      fail('GW-E-607', 429, { 'retry-after': String(bucket.retryAfterSec) })
      return
    }

    let service: GatewayServiceFace | null | undefined
    try {
      service = deps.getService()
    } catch (err) {
      service = null
      fail('GW-E-604', 503, undefined, undefined, err)
      return
    }
    if (!service || typeof service !== 'object') {
      fail('GW-E-604', 503)
      return
    }

    const work = (async (): Promise<Reply> => {
      // v1.10：冷启动先等待服务就绪，避免首帧 /workspaces、/status、/preview 读到空存储
      if (typeof (service as GatewayServiceFace).ready === 'function') {
        try {
          await (service as GatewayServiceFace).ready!()
        } catch {
          // ready 失败不阻断只读/兜底；后续接口按当前内存状态响应
        }
      }
      let body: unknown
      if (write && (methodRaw === 'POST' || methodRaw === 'PUT')) {
        const parsed = await readJsonBody(req, cfg.maxBodyBytes, false)
        if (!parsed.ok) throw new BridgeError(parsed.code, httpStatusOfCode(parsed.code, 400))
        body = parsed.value
      }
      if (ws) {
        return handleWorkspaces(ws, {
          req,
          url,
          service: service as GatewayServiceFace,
          cfg,
          body,
          mode: methodRaw,
          ...(deps.persistence ? { persistence: deps.persistence } : {}),
        })
      }
      return (endpoint as EndpointDef).handle({
        req,
        url,
        service: service as GatewayServiceFace,
        cfg,
        body,
        mode: methodRaw,
        ...(deps.persistence ? { persistence: deps.persistence } : {}),
      })
    })()

    try {
      const reply = await withTimeout(work, cfg.timeoutMs)
      if (res.headersSent || res.writableEnded) return
      if (methodRaw === 'GET') {
        sendOk(req, res, reply.data, reply.etag)
      } else {
        const body = JSON.stringify({ ok: true, data: reply.data })
        sendRaw(
          res,
          200,
          {
            ...securityHeaders(),
            'cache-control': 'no-store',
            'content-type': 'application/json; charset=utf-8',
            'content-length': String(Buffer.byteLength(body)),
          },
          body,
        )
      }
    } catch (err) {
      if (res.headersSent || res.writableEnded) return
      if (err instanceof BridgeError) {
        fail(err.code, err.status ?? httpStatusOfCode(err.code, 500), err.headers, err.errors)
      } else {
        try {
          service.recordError?.('http_bridge', err, 'GW-E-604')
        } catch {
          // ignore
        }
        fail('GW-E-604', 500, undefined, undefined, err)
      }
    }
  }

  return {
    get config() {
      return cfg
    },
    get limiter() {
      return limiter
    },
    get readLimiter() {
      return readLimiter
    },
    handle,
    routes: bridgeRoutes(handle),
  }
}

/** 把路由挂到宿主 webServer：单对象签名；单条失败不影响其余；返回统一 disposer。 */
export function registerBridge(
  webServer: WebServerFace,
  bridge: Bridge,
  onRouteError?: (err: unknown, path: string) => void,
): () => void {
  const register = webServer.register
  if (typeof register !== 'function') return () => undefined
  const disposers: Array<() => void> = []
  for (const route of bridge.routes) {
    try {
      const d = register.call(webServer, route)
      if (typeof d === 'function') disposers.push(d)
    } catch (err) {
      // 重复路由或宿主校验失败：跳过该条，不影响其它路由
      try {
        onRouteError?.(err, route.path)
      } catch {
        // ignore
      }
    }
  }
  return () => {
    for (const d of disposers.reverse()) {
      try {
        d()
      } catch {
        // ignore
      }
    }
    disposers.length = 0
  }
}

export { DESKTOP_MARKER }
