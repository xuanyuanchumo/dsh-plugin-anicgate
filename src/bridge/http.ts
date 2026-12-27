/**
 * HTTP 桥底层工具：固定文案、状态码映射、安全头、ETag/304、请求体限长、令牌桶。
 * 本模块不依赖 Cordis / 网关运行时，可被路由与单测直接引用。
 */
import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

/** 固定错误文案表（GW-E-xxx → 固定英文文案，绝不回显用户输入）。 */
export const ERROR_MESSAGES: Record<string, string> = {
  'GW-E-101': 'Tool manifest is invalid',
  'GW-E-102': 'Tool manifest is too large',
  'GW-E-103': 'Tool manifest schema version is unsupported',
  'GW-E-104': 'Declared tool did not register in time',
  'GW-E-105': 'Availability report is stale',
  'GW-E-201': 'Tool restriction failed',
  'GW-E-202': 'Empty allow list was rejected by the host',
  'GW-E-203': 'Required host capability is missing',
  'GW-E-204': 'Applied tool set does not match the target',
  'GW-E-301': 'Tool is not visible in the current scope',
  'GW-E-302': 'Tool is currently unavailable',
  'GW-E-303': 'Tool is denied by the user',
  'GW-E-304': 'Tool only allows manual unlock',
  'GW-E-305': 'Tool is not in the gateway pool',
  'GW-E-306': 'Denied tool limit reached',
  'GW-E-307': 'Tool is denied by the workspace policy',
  'GW-E-308': 'Tool is outside the workspace allowed scope',
  'GW-E-309': 'Workspace policy limit reached',
  'GW-E-401': 'Active tool limit reached',
  'GW-E-402': 'Active token budget reached',
  'GW-E-403': 'Per-step unlock limit reached',
  'GW-E-404': 'Tool is in unlock cooldown',
  'GW-E-501': 'Policy evaluation failed',
  'GW-E-502': 'Tool pool rebuild failed',
  'GW-E-503': 'Tool gateway is degraded',
  'GW-E-504': 'Session not found',
  'GW-E-601': 'Request or configuration is invalid',
  'GW-E-602': 'Request body is too large',
  'GW-E-603': 'HTTP method is not allowed',
  'GW-E-604': 'Tool gateway service is unavailable',
  'GW-E-605': 'Configuration revision conflict',
  'GW-E-606': 'Request origin is not allowed',
  'GW-E-607': 'Request rate limit exceeded',
  'GW-E-608': 'Content-Type must be application/json',
  'GW-E-609': 'Workspace revision conflict',
  'GW-E-610': 'Workspace policy patch is invalid',
  'GW-E-611': 'Workspace store is degraded',
  'GW-E-612': 'Workspace index not found',
  'GW-E-613': 'Session toolset revision conflict',
  'GW-E-614': 'Session toolset patch is invalid',
  'GW-E-615': 'Session toolset store is degraded',
}

export function fixedMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? 'Request failed'
}

const STATUS_BY_CODE: Record<string, number> = {
  'GW-E-301': 403,
  'GW-E-302': 409,
  'GW-E-303': 409,
  'GW-E-304': 409,
  'GW-E-305': 404,
  'GW-E-306': 409,
  'GW-E-307': 409,
  'GW-E-308': 409,
  'GW-E-309': 400,
  'GW-E-401': 409,
  'GW-E-402': 409,
  'GW-E-403': 429,
  'GW-E-404': 429,
  'GW-E-503': 503,
  'GW-E-504': 404,
  'GW-E-601': 400,
  'GW-E-602': 413,
  'GW-E-603': 405,
  'GW-E-604': 503,
  'GW-E-605': 409,
  'GW-E-606': 403,
  'GW-E-607': 429,
  'GW-E-608': 415,
  'GW-E-609': 409,
  'GW-E-610': 400,
  'GW-E-611': 503,
  'GW-E-612': 404,
  'GW-E-613': 409,
  'GW-E-614': 400,
  'GW-E-615': 503,
}

export function httpStatusOfCode(code: string | undefined, fallback = 400): number {
  if (!code) return fallback
  return STATUS_BY_CODE[code] ?? fallback
}

/** 读取请求头（兼容 string[] 与缺失）。 */
export function headerOf(req: IncomingMessage, name: string): string | undefined {
  const headers = req.headers as Record<string, string | string[] | undefined> | undefined
  if (!headers) return undefined
  const value = headers[name.toLowerCase()]
  if (Array.isArray(value)) return value[0]
  return typeof value === 'string' ? value : undefined
}

/** 所有响应统一附带的安全头（不开启 CORS，不新开端口）。 */
export function securityHeaders(): Record<string, string> {
  return {
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
    'cross-origin-opener-policy': 'same-origin',
    'x-permitted-cross-domain-policies': 'none',
    // v1.26：JSON API 响应禁止任何子资源加载/脚本执行/被嵌入（纯数据接口）。
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  }
}

export function sendRaw(
  res: ServerResponse,
  status: number,
  headers: Record<string, string>,
  body?: string,
): void {
  try {
    if (res.writableEnded || res.headersSent) return
    res.statusCode = status
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value)
    if (body === undefined) res.end()
    else res.end(body)
  } catch {
    // 响应已关闭：忽略
  }
}

export function sendNotModified(res: ServerResponse, etag: string): void {
  sendRaw(res, 304, {
    ...securityHeaders(),
    'cache-control': 'no-store',
    etag,
  })
}

function etagOfText(text: string): string {
  return `"${createHash('sha256').update(text).digest('hex').slice(0, 16)}"`
}

export function sendOk(
  req: IncomingMessage,
  res: ServerResponse,
  data: unknown,
  etag?: string,
): void {
  const isGet = ((req.method ?? 'GET') as string).toUpperCase() === 'GET'
  let tag = etag
  let dataText: string | undefined
  let serialized = false
  if (tag === undefined) {
    if (isGet) {
      // v1.26：GET 自动 ETag 只序列化一次 data，响应体直接复用（去掉双重 JSON.stringify）。
      dataText = JSON.stringify(data)
      serialized = true
      tag = etagOfText(dataText === undefined ? 'null' : dataText)
    } else {
      tag = ''
    }
  }
  if (tag !== '' && isGet && ifNoneMatch(req, tag)) {
    sendNotModified(res, tag)
    return
  }
  if (!serialized) dataText = JSON.stringify(data)
  const body =
    dataText === undefined ? JSON.stringify({ ok: true, data }) : `{"ok":true,"data":${dataText}}`
  const headers: Record<string, string> = {
    ...securityHeaders(),
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(body)),
  }
  if (tag !== '' && isGet) headers.etag = tag
  sendRaw(res, 200, headers, body)
}

export function sendError(
  res: ServerResponse,
  code: string,
  status?: number,
  extraHeaders?: Record<string, string>,
  errors?: string[],
): void {
  // v1.8：可选 errors 仅承载固定结构路径/短文案（如 GW-E-601 配置错误路径），不回显用户输入值
  const safeErrors = Array.isArray(errors)
    ? errors
        .filter((e): e is string => typeof e === 'string')
        .slice(0, 30)
        .map((e) => e.slice(0, 120))
    : []
  const body = JSON.stringify({
    ok: false,
    code,
    message: fixedMessage(code),
    ...(safeErrors.length > 0 ? { errors: safeErrors } : {}),
  })
  sendRaw(
    res,
    status ?? httpStatusOfCode(code, 500),
    {
      ...securityHeaders(),
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(Buffer.byteLength(body)),
      ...extraHeaders,
    },
    body,
  )
}

/** 数据 ETag（弱等价：对序列化结果取 sha256 前 16 位）。 */
export function computeEtag(data: unknown): string {
  let text: string
  try {
    text = JSON.stringify(data) ?? 'null'
  } catch {
    text = 'null'
  }
  return `"${createHash('sha256').update(text).digest('hex').slice(0, 16)}"`
}

/** 修订号 ETag：`"<revision>"`（/config 与 /workspaces/:idx 约定）。 */
export function revisionEtag(revision: number): string {
  return `"${String(revision)}"`
}

function normalizeEtagToken(token: string): string {
  let t = token.trim()
  if (t.startsWith('W/') || t.startsWith('w/')) t = t.slice(2).trim()
  if (t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1)
  return t
}

/** If-None-Match 是否命中（支持 `*`、逗号列表、弱比较、带/不带引号）。 */
export function ifNoneMatch(req: IncomingMessage, etag: string): boolean {
  const raw = headerOf(req, 'if-none-match')
  if (!raw) return false
  const target = normalizeEtagToken(etag)
  for (const part of raw.split(',')) {
    const token = part.trim()
    if (token === '*') return true
    if (normalizeEtagToken(token) === target) return true
  }
  return false
}

/** 解析 If-Match：仅接受非负整数（允许带引号或 W/ 前缀），否则返回 null。 */
export function parseIfMatch(req: IncomingMessage): number | null {
  const raw = headerOf(req, 'if-match')
  if (raw === undefined) return null
  const token = normalizeEtagToken(raw)
  if (!/^\d{1,12}$/.test(token)) return null
  const value = Number(token)
  return Number.isSafeInteger(value) ? value : null
}

function peerAddress(req: IncomingMessage): string {
  const raw = (req.socket as { remoteAddress?: string } | undefined)?.remoteAddress ?? ''
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw
}

/**
 * 解析 Host 头（host[:port]，支持 IPv6 方括号）；非法返回 null。
 * v1.9：同源比较改为「主机名 + 有效端口」精确匹配，避免 `Host: localhost:80` 被 `https://localhost`（443）误判同源。
 */
export function parseHostHeader(
  raw: string,
): { hostname: string; port: string; hasPort: boolean } | null {
  const low = raw.trim().toLowerCase()
  if (!low) return null
  let host: string
  let port = ''
  if (low.startsWith('[')) {
    const end = low.indexOf(']')
    if (end < 0) return null
    host = low.slice(1, end)
    const rest = low.slice(end + 1)
    if (rest !== '') {
      if (!/^:\d{1,5}$/.test(rest)) return null
      port = rest.slice(1)
    }
  } else {
    const first = low.indexOf(':')
    if (first >= 0) {
      if (first !== low.lastIndexOf(':')) return null // 裸 IPv6 必须带方括号
      host = low.slice(0, first)
      port = low.slice(first + 1)
      if (!/^\d{1,5}$/.test(port)) return null
    } else {
      host = low
    }
  }
  if (!host) return null
  if (port && (Number(port) < 1 || Number(port) > 65535)) return null
  return { hostname: host, port, hasPort: port !== '' }
}

function stripBrackets(hostname: string): string {
  const low = hostname.toLowerCase()
  return low.startsWith('[') && low.endsWith(']') ? low.slice(1, -1) : low
}

function effectivePort(url: URL): string {
  if (url.port) return url.port
  if (url.protocol === 'https:') return '443'
  if (url.protocol === 'http:') return '80'
  return ''
}

/** 仅接受本机回环连接（不新开端口、不暴露到局域网）。 */
export function isLoopback(req: IncomingMessage): boolean {
  const address = peerAddress(req)
  return address === '::1' || address === '127.0.0.1' || address.startsWith('127.')
}

/** Host 头仅允许回环名称（防 DNS rebinding）。 */
export function isAllowedHost(req: IncomingMessage): boolean {
  const raw = headerOf(req, 'host')
  if (!raw) return false
  const parsed = parseHostHeader(raw)
  if (!parsed) return false
  const host = parsed.hostname
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true
  const octets = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  return octets !== null && octets.slice(1).every((part) => Number(part) <= 255)
}

/** 面板在 DSH Desktop 的 dsh-app:// 协议下附加的标记（跨站表单/普通 fetch 无法设置）。 */
export const DESKTOP_MARKER = 'x-dsh-tg-desktop'

/**
 * 同源校验：
 * - `Sec-Fetch-Site`（存在时）必须为 same-origin / none；
 * - 有 `Origin` 时必须与 `Host` 同源（主机名大小写无关 + 有效端口一致；桌面端仅放行 dsh-app://app）；
 * - 写路由无 `Origin` 时必须带桌面标记（浏览器跨站表单移除不了该自定义头）。
 */
export function isSameOrigin(req: IncomingMessage, requireOrigin: boolean): boolean {
  const fetchSite = headerOf(req, 'sec-fetch-site')
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false
  const origin = headerOf(req, 'origin')
  if (!origin) {
    if (!requireOrigin) return true
    return headerOf(req, DESKTOP_MARKER) === '1'
  }
  try {
    const parsed = new URL(origin)
    if (parsed.protocol === 'dsh-app:' && parsed.host === 'app') return true
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const hostHeader = headerOf(req, 'host')
    if (!hostHeader) return false
    const hostParsed = parseHostHeader(hostHeader)
    if (!hostParsed) return false
    // v1.10：Host 未显式带端口时按传输层协议取默认端口（TLS socket → 443，明文 → 80）
    const encrypted = (req.socket as unknown as { encrypted?: boolean } | null)?.encrypted === true
    const hostPort = hostParsed.hasPort ? hostParsed.port : encrypted ? '443' : '80'
    return (
      stripBrackets(parsed.hostname) === hostParsed.hostname && effectivePort(parsed) === hostPort
    )
  } catch {
    return false
  }
}

/** 写路由令牌桶（全局单一桶，默认 10/s 突发 20）。 */
export class TokenBucket {
  private tokens: number
  private last: number

  constructor(
    private readonly ratePerSec: number,
    private readonly burst: number,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.tokens = Math.max(1, burst)
    this.last = this.now()
  }

  take(): { ok: boolean; retryAfterSec: number } {
    const now = this.now()
    const elapsed = Math.max(0, now - this.last) / 1000
    this.last = now
    this.tokens = Math.min(this.burst, this.tokens + elapsed * this.ratePerSec)
    if (this.tokens >= 1) {
      this.tokens -= 1
      return { ok: true, retryAfterSec: 0 }
    }
    const wait = Math.max(1, Math.ceil((1 - this.tokens) / Math.max(0.001, this.ratePerSec)))
    return { ok: false, retryAfterSec: wait }
  }
}

export type BodyResult = { ok: true; value: unknown } | { ok: false; code: 'GW-E-602' | 'GW-E-601' }

/** 读取并解析 JSON 请求体：超 maxBytes → 413 GW-E-602；非法 JSON → 400 GW-E-601。 */
export function readJsonBody(
  req: IncomingMessage,
  maxBytes: number,
  allowEmpty = false,
): Promise<BodyResult> {
  return new Promise((resolve) => {
    let done = false
    const finish = (result: BodyResult): void => {
      if (done) return
      done = true
      resolve(result)
    }
    // v1.10：先挂错误/中止监听，避免超限提前返回后或读体期间的错误事件无人处理
    req.on('error', () => finish({ ok: false, code: 'GW-E-601' }))
    req.on('aborted', () => finish({ ok: false, code: 'GW-E-601' }))
    req.on('close', () => {
      if (!done && (req as { complete?: boolean }).complete !== true)
        finish({ ok: false, code: 'GW-E-601' })
    })
    const lengthHeader = headerOf(req, 'content-length')
    if (lengthHeader !== undefined) {
      const declared = Number(lengthHeader)
      if (Number.isFinite(declared) && declared > maxBytes) {
        try {
          ;(req as { resume?: () => void }).resume?.()
        } catch {
          // ignore
        }
        finish({ ok: false, code: 'GW-E-602' })
        return
      }
    }
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: unknown) => {
      if (done) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      size += buf.length
      if (size > maxBytes) {
        try {
          ;(req as { resume?: () => void }).resume?.()
        } catch {
          // ignore
        }
        finish({ ok: false, code: 'GW-E-602' })
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (done) return
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text === '') {
        if (allowEmpty) finish({ ok: true, value: undefined })
        else finish({ ok: false, code: 'GW-E-601' })
        return
      }
      try {
        finish({ ok: true, value: JSON.parse(text) as unknown })
      } catch {
        finish({ ok: false, code: 'GW-E-601' })
      }
    })
  })
}
