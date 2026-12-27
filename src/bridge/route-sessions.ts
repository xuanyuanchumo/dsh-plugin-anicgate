/**
 * v1.39：会话前缀路由（/api/tool-gateway/session/:ref 与 /session/:ref/toolset）。
 * 只接受不透明 sessionRef（sr_<16hex>），不接收原始会话 ID；GET 返回只读投影，PUT 写入会话最小工具集 delta。
 */
import { normalizeSessionToolsetPatch } from '../session/toolset-store.js'
import { isSessionRef } from '../shared/session-ref.js'
import { parseIfMatch, revisionEtag } from './http.js'
import {
  BridgeError,
  SESSION_BASE,
  type Method,
  type Reply,
  type RouteContext,
} from './route-types.js'

export interface SessionClass {
  kind: 'detail' | 'toolset'
  ref: string
  allowed: Method[]
  write: boolean
}

export function classifySession(pathname: string): SessionClass | null {
  if (!pathname.startsWith(`${SESSION_BASE}/`)) return null
  const rest = pathname.slice(SESSION_BASE.length + 1)
  const m = /^([^/]{1,64})(\/toolset)?$/.exec(rest)
  if (!m) return null
  const ref = m[1] as string
  if (m[2] === '/toolset') return { kind: 'toolset', ref, allowed: ['PUT'], write: true }
  return { kind: 'detail', ref, allowed: ['GET'], write: false }
}

export async function handleSession(sc: SessionClass, ctx: RouteContext): Promise<Reply> {
  if (!isSessionRef(sc.ref)) throw new BridgeError('GW-E-601', 400)
  if (sc.kind === 'detail') {
    if (typeof ctx.service.getSessionToolset !== 'function') throw new BridgeError('GW-E-604', 503)
    const detail = ctx.service.getSessionToolset(sc.ref)
    if (!detail) throw new BridgeError('GW-E-504', 404)
    return { data: detail, etag: revisionEtag(detail.revision) }
  }
  if (typeof ctx.service.putSessionToolset !== 'function') throw new BridgeError('GW-E-604', 503)
  const ifMatch = parseIfMatch(ctx.req)
  if (ifMatch === null) throw new BridgeError('GW-E-601', 400)
  const patch = normalizeSessionToolsetPatch(ctx.body)
  if (!patch) throw new BridgeError('GW-E-614', 400)
  const result = await ctx.service.putSessionToolset(sc.ref, patch, { ifMatch })
  if (!result.ok || !result.detail) throw new BridgeError(result.code ?? 'GW-E-604')
  return { data: result.detail, etag: revisionEtag(result.detail.revision) }
}
