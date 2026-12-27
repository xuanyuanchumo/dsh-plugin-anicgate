/** 面板 HTTP 桥：21 条逻辑路由（13 exact + workspaces/session 两条前缀）；强制单对象注册，仅宿主提供 webServer 时注册。 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import type { GatewayServiceFace } from './service.js'
import { normalizeBridgeConfig, type BridgeConfig } from './config.js'
import {
  TokenBucket,
  DESKTOP_MARKER,
  headerOf,
  httpStatusOfCode,
  isAllowedHost,
  isLoopback,
  isSameOrigin,
  readJsonBody,
  sendError,
  sendOk,
  sendRaw,
  securityHeaders,
} from './http.js'
import {
  BridgeError,
  EXACT_BY_PATH,
  EXACT_GROUPS,
  SESSION_BASE,
  WORKSPACES_BASE,
  allowHeader,
  classifySession,
  classifyWorkspaces,
  handleSession,
  handleWorkspaces,
  type BridgePersistence,
  type EndpointDef,
  type ExactGroup,
  type Method,
  type Reply,
  type SessionClass,
  type WorkspaceClass,
} from './route-table.js'
export {
  API_BASE,
  SESSION_BASE,
  WORKSPACES_BASE,
  type Method,
  type BridgePersistence,
  type BridgePersistenceInfo,
  type BridgePersistenceResult,
} from './route-table.js'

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
  routes.push({ kind: 'prefix', path: SESSION_BASE, auth: 'anonymous', handler: handle })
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
    let sc: SessionClass | null = null
    let isSession = false
    if (!exact && (pathname === WORKSPACES_BASE || pathname.startsWith(`${WORKSPACES_BASE}/`))) {
      isWorkspaces = true
      ws = classifyWorkspaces(pathname)
    }
    if (!exact && pathname.startsWith(`${SESSION_BASE}/`)) {
      isSession = true
      sc = classifySession(pathname)
    }
    if (!exact && !isWorkspaces && !isSession) {
      fail('GW-E-604', 404)
      return
    }
    if (isWorkspaces && !ws) {
      fail('GW-E-612', 404)
      return
    }
    if (isSession && !sc) {
      fail('GW-E-604', 404)
      return
    }
    const allowed: Method[] = exact
      ? (Object.keys(exact.methods) as Method[])
      : isWorkspaces
        ? (ws as WorkspaceClass).allowed
        : (sc as SessionClass).allowed
    if (!allowed.includes(methodRaw)) {
      fail('GW-E-603', 405, allowHeader(allowed))
      return
    }
    const endpoint: EndpointDef | undefined = exact ? exact.methods[methodRaw] : undefined
    // 工作空间/会话前缀路由按方法区分：PUT/DELETE 是写操作（同源 + 限流），GET 只读
    const write = exact
      ? endpoint?.write === true
      : isWorkspaces && ws
        ? ws.kind === 'suggestion' ||
          ws.kind === 'preview' ||
          (ws.kind === 'detail' && methodRaw !== 'GET')
        : sc
          ? sc.write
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
      if (sc) {
        return handleSession(sc, {
          req,
          url,
          service: service as GatewayServiceFace,
          cfg,
          body,
          mode: methodRaw,
          ...(deps.persistence ? { persistence: deps.persistence } : {}),
        })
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
