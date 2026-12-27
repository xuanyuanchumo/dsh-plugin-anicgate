/**
 * v1.38：会话详情前缀路由（/api/tool-gateway/session/:ref）。
 * 只接受不透明 sessionRef（sr_<16hex>），不接收原始会话 ID；返回会话级最小工具集只读投影。
 */
import { isSessionRef } from '../shared/session-ref.js'
import { revisionEtag } from './http.js'
import {
  BridgeError,
  SESSION_BASE,
  type Method,
  type Reply,
  type RouteContext,
} from './route-types.js'

export interface SessionClass {
  kind: 'detail'
  ref: string
  allowed: Method[]
  write: boolean
}

export function classifySession(pathname: string): SessionClass | null {
  if (!pathname.startsWith(`${SESSION_BASE}/`)) return null
  const rest = pathname.slice(SESSION_BASE.length + 1)
  const m = /^([^/]{1,64})$/.exec(rest)
  if (!m) return null
  return { kind: 'detail', ref: m[1] as string, allowed: ['GET'], write: false }
}

export function handleSession(sc: SessionClass, ctx: RouteContext): Reply {
  if (!isSessionRef(sc.ref)) throw new BridgeError('GW-E-601', 400)
  if (typeof ctx.service.getSessionToolset !== 'function') throw new BridgeError('GW-E-604', 503)
  const detail = ctx.service.getSessionToolset(sc.ref)
  if (!detail) throw new BridgeError('GW-E-504', 404)
  return { data: detail, etag: revisionEtag(detail.revision) }
}
