/**
 * 面板 HTTP 客户端：同源相对路径、桌面端标记头、GET 10s / 写 15s 超时、
 * 内存 ETag 缓存（If-None-Match → 304 复用）、AbortController 取消、统一错误码。
 */
const GET_TIMEOUT_MS = 10000
const WRITE_TIMEOUT_MS = 15000
const DESKTOP_MARKER = 'x-dsh-tg-desktop'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
    /** v1.8：GW-E-601 配置校验错误路径等结构化细节（仅字段路径，不含用户输入值）。 */
    readonly errors?: string[],
  ) {
    super(message ?? code)
    this.name = 'ApiError'
  }
}

interface CacheEntry {
  etag: string
  data: unknown
  at: number
}

const getCache = new Map<string, CacheEntry>()
const MAX_CACHE_ENTRIES = 64

function setCache(path: string, entry: CacheEntry): void {
  getCache.delete(path)
  while (getCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = getCache.keys().next().value
    if (oldest === undefined) break
    getCache.delete(oldest)
  }
  getCache.set(path, { ...entry, at: Date.now() })
}

export function clearApiCache(): void {
  getCache.clear()
}

export function isAborted(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'ABORTED'
}

function makeAbort(
  external: AbortSignal | undefined,
  ms: number,
): { signal: AbortSignal; done: () => void; timedOut: () => boolean } {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, ms)
  const onAbort = (): void => controller.abort()
  if (external) {
    if (external.aborted) controller.abort()
    else external.addEventListener('abort', onAbort, { once: true })
  }
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer)
      external?.removeEventListener('abort', onAbort)
    },
    timedOut: () => timedOut,
  }
}

interface Envelope<T> {
  ok?: boolean
  data?: T
  code?: string
  message?: string
  errors?: string[]
}

async function readEnvelope<T>(res: Response): Promise<Envelope<T> | null> {
  try {
    return (await res.json()) as Envelope<T>
  } catch {
    return null
  }
}

/** GET 请求：成功缓存 ETag；命中 304 复用缓存数据（若在途期间缓存被写请求清空，则改为无条件重取一次）。 */
export async function apiGet<T>(
  path: string,
  opts: { signal?: AbortSignal; force?: boolean; ttlMs?: number } = {},
): Promise<T> {
  const cachedAtCall = getCache.get(path)
  if (
    !opts.force &&
    cachedAtCall &&
    opts.ttlMs &&
    opts.ttlMs > 0 &&
    Date.now() - cachedAtCall.at < opts.ttlMs
  ) {
    return cachedAtCall.data as T
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const force = opts.force === true || attempt > 0
    const cached = getCache.get(path)
    const headers: Record<string, string> = { accept: 'application/json', [DESKTOP_MARKER]: '1' }
    if (cached && !force) headers['if-none-match'] = cached.etag
    const guard = makeAbort(opts.signal, GET_TIMEOUT_MS)
    try {
      const res = await fetch(path, {
        method: 'GET',
        headers,
        signal: guard.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (res.status === 304) {
        if (cached && getCache.get(path) === cached) return cached.data as T
        if (attempt > 0) throw new ApiError(304, 'GW-E-604')
        continue
      }
      const payload = await readEnvelope<T>(res)
      if (!res.ok || !payload || payload.ok !== true) {
        throw new ApiError(
          res.status,
          payload?.code ?? 'GW-E-604',
          payload?.message,
          payload?.errors,
        )
      }
      const etag = res.headers.get('etag') ?? ''
      if (etag) setCache(path, { etag, data: payload.data, at: Date.now() })
      else getCache.delete(path)
      return payload.data as T
    } catch (err) {
      if (err instanceof ApiError) throw err
      if (opts.signal?.aborted) throw new ApiError(0, 'ABORTED')
      throw new ApiError(0, guard.timedOut() ? 'GW-E-604' : 'GW-E-604')
    } finally {
      guard.done()
    }
  }
  throw new ApiError(0, 'GW-E-604')
}

/** 写请求（POST/PUT/DELETE）：不自动重放；成功后清空读缓存。 */
export async function apiWrite<T>(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  opts: { ifMatch?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json', [DESKTOP_MARKER]: '1' }
  if (method !== 'DELETE' || body !== undefined) headers['content-type'] = 'application/json'
  if (opts.ifMatch !== undefined) headers['if-match'] = String(opts.ifMatch)
  const guard = makeAbort(opts.signal, WRITE_TIMEOUT_MS)
  try {
    const res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: guard.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const payload = await readEnvelope<T>(res)
    if (!res.ok || !payload || payload.ok !== true) {
      throw new ApiError(res.status, payload?.code ?? 'GW-E-604', payload?.message, payload?.errors)
    }
    getCache.clear()
    return payload.data as T
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (opts.signal?.aborted) throw new ApiError(0, 'ABORTED')
    throw new ApiError(0, guard.timedOut() ? 'GW-E-604' : 'GW-E-604')
  } finally {
    guard.done()
  }
}

/** v1.9：工作空间影响预览（POST /workspaces/:idx/preview，纯计算，不清空 GET 缓存）。 */
export async function apiPreviewWorkspace<T>(
  idx: string,
  patch: unknown,
  opts: { signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    accept: 'application/json',
    'content-type': 'application/json',
    [DESKTOP_MARKER]: '1',
  }
  const guard = makeAbort(opts.signal, WRITE_TIMEOUT_MS)
  try {
    const res = await fetch(`${workspacePath(idx)}/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify(patch),
      signal: guard.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const payload = await readEnvelope<T>(res)
    if (!res.ok || !payload || payload.ok !== true) {
      throw new ApiError(res.status, payload?.code ?? 'GW-E-604', payload?.message, payload?.errors)
    }
    return payload.data as T
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (opts.signal?.aborted) throw new ApiError(0, 'ABORTED')
    throw new ApiError(0, guard.timedOut() ? 'GW-E-604' : 'GW-E-604')
  } finally {
    guard.done()
  }
}

export const API = {
  status: '/api/tool-gateway/status',
  sessions: '/api/tool-gateway/sessions',
  pool: '/api/tool-gateway/pool',
  poolPlugins: '/api/tool-gateway/pool/plugins',
  explain: '/api/tool-gateway/explain',
  unlock: '/api/tool-gateway/unlock',
  deny: '/api/tool-gateway/deny',
  undeny: '/api/tool-gateway/undeny',
  audit: '/api/tool-gateway/audit',
  config: '/api/tool-gateway/config',
  workspaces: '/api/tool-gateway/workspaces',
  /** v1.28：诊断可观测快照（指标 / 错误聚合 / 步骤摘要 / 最近日志 / 持久化统计）。 */
  diagnostics: '/api/tool-gateway/diagnostics',
} as const

export function workspacePath(idx: string): string {
  return `${API.workspaces}/${encodeURIComponent(idx)}`
}

/** v1.38：不透明会话引用路径（sr_<16hex>，不携带原始会话 ID）。 */
export function sessionPath(ref: string): string {
  return `/api/tool-gateway/session/${encodeURIComponent(ref)}`
}

export function errorText(err: unknown): {
  code: string
  status: number
  errors?: string[]
} {
  if (err instanceof ApiError)
    return { code: err.code, status: err.status, ...(err.errors ? { errors: err.errors } : {}) }
  return { code: 'GW-E-604', status: 0 }
}
