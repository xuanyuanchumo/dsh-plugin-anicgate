/**
 * 面板 HTTP 桥：15 条逻辑路由（9 条 exact + 1 条 workspaces 前缀分发 5 条子路由 + config 的 GET/PUT 共用 exact）。
 * 路由注册强制单对象签名 `webServer.register({ kind, path, handler })`；仅当宿主提供 webServer 时注册。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type {
  GatewayServiceFace,
  WorkspaceDetail,
  WorkspacePatch,
  WorkspaceResult,
  WorkspaceSummary,
} from './service.js'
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

export interface BridgeConfig {
  enabled: boolean
  maxBodyBytes: number
  timeoutMs: number
  writeRatePerSec: number
  writeRateBurst: number
  readRatePerSec: number
  readRateBurst: number
}

export const DEFAULT_BRIDGE_CONFIG: BridgeConfig = {
  enabled: true,
  maxBodyBytes: 262144,
  timeoutMs: 60000,
  writeRatePerSec: 10,
  writeRateBurst: 20,
  readRatePerSec: 50,
  readRateBurst: 100,
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.floor(n)))
}

/** 配置归一化与边界钳制（来自宿主插件配置，不可信）。 */
export function normalizeBridgeConfig(raw: unknown): BridgeConfig {
  const rec =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  return {
    enabled: rec.enabled === undefined ? DEFAULT_BRIDGE_CONFIG.enabled : rec.enabled !== false,
    maxBodyBytes: clampInt(
      rec.maxBodyBytes,
      DEFAULT_BRIDGE_CONFIG.maxBodyBytes,
      1024,
      4 * 1024 * 1024,
    ),
    timeoutMs: clampInt(rec.timeoutMs, DEFAULT_BRIDGE_CONFIG.timeoutMs, 100, 120000),
    writeRatePerSec: clampInt(rec.writeRatePerSec, DEFAULT_BRIDGE_CONFIG.writeRatePerSec, 1, 1000),
    writeRateBurst: clampInt(rec.writeRateBurst, DEFAULT_BRIDGE_CONFIG.writeRateBurst, 1, 2000),
    readRatePerSec: clampInt(rec.readRatePerSec, DEFAULT_BRIDGE_CONFIG.readRatePerSec, 1, 1000),
    readRateBurst: clampInt(rec.readRateBurst, DEFAULT_BRIDGE_CONFIG.readRateBurst, 1, 2000),
  }
}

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

export interface BridgeDeps {
  getService: () => GatewayServiceFace | null | undefined
  config: BridgeConfig
  now?: () => number
}

class BridgeError extends Error {
  constructor(
    readonly code: string,
    readonly status?: number,
    readonly headers?: Record<string, string>,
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

const TOOL_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/
const SESSION_INDEX_RE = /^s\d{1,9}$/
const POOL_STATES = new Set(['active', 'suspended', 'denied', 'absent', 'manual'])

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
  kind: 'list' | 'detail' | 'suggestion'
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
  const m = /^(w\d{1,6})(\/suggestions)?$/.exec(rest)
  if (!m) return null
  const idx = m[1] as string
  if (m[2]) return { kind: 'suggestion', idx, allowed: ['POST'], write: true }
  return { kind: 'detail', idx, allowed: ['GET', 'PUT', 'DELETE'], write: false }
}

function allowHeader(allowed: Method[]): Record<string, string> {
  return { allow: allowed.join(', ') }
}

async function handleWorkspaces(ws: WorkspaceClass, ctx: RouteContext): Promise<Reply> {
  const { service, body } = ctx
  if (ws.kind === 'list') {
    if (typeof service.listWorkspaces !== 'function') throw new BridgeError('GW-E-604', 503)
    return { data: { workspaces: service.listWorkspaces() } }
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
    const found =
      typeof service.listWorkspaces === 'function'
        ? service.listWorkspaces().find((w) => w.index === idx)
        : undefined
    if (!found) throw new BridgeError('GW-E-612', 404)
    return { data: found, etag: '' }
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
      path: p('/sessions'),
      methods: {
        GET: {
          write: false,
          handle: ({ service }) => ({ data: { sessions: service.status().sessions } }),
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
            if (typeof service.auditEvents !== 'function') throw new BridgeError('GW-E-604', 503)
            const limit = parseLimit(url, 100, 500)
            const kind = (url.searchParams.get('kind') ?? '').trim().slice(0, 64)
            return { data: service.auditEvents(limit, kind === '' ? undefined : kind) }
          },
        },
      },
    },
    {
      path: p('/config'),
      methods: {
        GET: {
          write: false,
          handle: ({ service }) => {
            if (typeof service.getConfig !== 'function') throw new BridgeError('GW-E-604', 503)
            const env = service.getConfig()
            return { data: env, etag: revisionEtag(env.revision) }
          },
        },
        PUT: {
          write: true,
          handle: ({ service, body, req }) => {
            if (typeof service.updateConfig !== 'function') throw new BridgeError('GW-E-604', 503)
            const ifMatch = parseIfMatch(req)
            if (ifMatch === null) throw new BridgeError('GW-E-601', 400)
            const patch = asObject(body)
            const res = service.updateConfig(patch, { ifMatch })
            if (!res.ok)
              throw new BridgeError(res.code ?? 'GW-E-601', httpStatusOfCode(res.code, 400))
            return { data: { revision: res.revision, config: res.config } }
          },
        },
      },
    },
  ]
}

const EXACT_GROUPS: readonly ExactGroup[] = buildExactGroups()
const EXACT_BY_PATH = new Map<string, ExactGroup>(EXACT_GROUPS.map((g) => [g.path, g]))

/** 全部对外路由注册清单：9 条 exact + 1 条 workspaces 前缀（覆盖 5 条子路由与列表）。 */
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
  const cfg = deps.config
  const limiter = new TokenBucket(cfg.writeRatePerSec, cfg.writeRateBurst, deps.now)
  const readLimiter = new TokenBucket(cfg.readRatePerSec, cfg.readRateBurst, deps.now)

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      sendError(res, 'GW-E-601', 400)
      return
    }
    const methodRaw = (req.method ?? 'GET').toUpperCase() as Method
    const pathname = url.pathname

    if (!securityLoopback(req, res)) return

    // 路径分组
    let exact: ExactGroup | undefined = EXACT_BY_PATH.get(pathname)
    let ws: WorkspaceClass | null = null
    let isWorkspaces = false
    if (!exact && (pathname === WORKSPACES_BASE || pathname.startsWith(`${WORKSPACES_BASE}/`))) {
      isWorkspaces = true
      ws = classifyWorkspaces(pathname)
    }
    if (!exact && !isWorkspaces) {
      sendError(res, 'GW-E-604', 404)
      return
    }
    if (isWorkspaces && !ws) {
      sendError(res, 'GW-E-612', 404)
      return
    }
    const allowed: Method[] = exact
      ? (Object.keys(exact.methods) as Method[])
      : (ws as WorkspaceClass).allowed
    if (!allowed.includes(methodRaw)) {
      sendError(res, 'GW-E-603', 405, allowHeader(allowed))
      return
    }
    const endpoint: EndpointDef | undefined = exact ? exact.methods[methodRaw] : undefined
    // 工作空间前缀路由按方法区分：PUT/DELETE 是写操作（同源 + 限流），GET 只读
    const write = exact
      ? endpoint?.write === true
      : ws
        ? ws.kind === 'suggestion' || (ws.kind === 'detail' && methodRaw !== 'GET')
        : false
    if (!isSameOrigin(req, write)) {
      sendError(res, 'GW-E-606', 403)
      return
    }
    if (write && (methodRaw === 'POST' || methodRaw === 'PUT')) {
      const contentType = (headerOf(req, 'content-type') ?? '').toLowerCase()
      if (!contentType.startsWith('application/json')) {
        sendError(res, 'GW-E-608', 415)
        return
      }
    }
    // 写路由用 write limiter，读路由用 read limiter（独立令牌桶；429 均返回 GW-E-607 + Retry-After）
    const bucket = (write ? limiter : readLimiter).take()
    if (!bucket.ok) {
      sendError(res, 'GW-E-607', 429, { 'retry-after': String(bucket.retryAfterSec) })
      return
    }

    let service: GatewayServiceFace | null | undefined
    try {
      service = deps.getService()
    } catch {
      service = null
    }
    if (!service || typeof service !== 'object') {
      sendError(res, 'GW-E-604', 503)
      return
    }

    const work = (async (): Promise<Reply> => {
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
        })
      }
      return (endpoint as EndpointDef).handle({
        req,
        url,
        service: service as GatewayServiceFace,
        cfg,
        body,
        mode: methodRaw,
      })
    })()

    try {
      const reply = await withTimeout(work, cfg.timeoutMs)
      if (res.headersSent || res.writableEnded) return
      if (methodRaw === 'GET') {
        sendOk(req, res, reply.data, reply.etag)
      } else {
        sendRaw(
          res,
          200,
          {
            ...securityHeaders(),
            'cache-control': 'no-store',
            'content-type': 'application/json; charset=utf-8',
            'content-length': String(
              Buffer.byteLength(JSON.stringify({ ok: true, data: reply.data })),
            ),
          },
          JSON.stringify({ ok: true, data: reply.data }),
        )
      }
    } catch (err) {
      if (res.headersSent || res.writableEnded) return
      if (err instanceof BridgeError) {
        sendError(res, err.code, err.status ?? httpStatusOfCode(err.code, 500), err.headers)
      } else {
        sendError(res, 'GW-E-604', 500)
      }
    }
  }

  return { config: cfg, limiter, readLimiter, handle, routes: bridgeRoutes(handle) }
}

function securityLoopback(req: IncomingMessage, res: ServerResponse): boolean {
  if (!isLoopback(req) || !isAllowedHost(req)) {
    sendError(res, 'GW-E-606', 403)
    return false
  }
  return true
}

/** 把路由挂到宿主 webServer：单对象签名；单条失败不影响其余；返回统一 disposer。 */
export function registerBridge(webServer: WebServerFace, bridge: Bridge): () => void {
  const register = webServer.register
  if (typeof register !== 'function') return () => undefined
  const disposers: Array<() => void> = []
  for (const route of bridge.routes) {
    try {
      const d = register.call(webServer, route)
      if (typeof d === 'function') disposers.push(d)
    } catch {
      // 重复路由或宿主校验失败：跳过该条，不影响其它路由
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
