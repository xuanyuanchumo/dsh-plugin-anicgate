/**
 * v1.33：workspaces 前缀路由分发域（从 bridge/route-table.ts 拆分）。
 * 承载 /workspaces* 路径分类、Allow 头、摘要投影与 GET/PUT/DELETE/preview/suggestion 分发；
 * 仅调用 GatewayServiceFace 方法并通过 BridgeError 抛出统一错误码，不持有连接/令牌桶。
 */
import type {
  WorkspaceDetail,
  WorkspacePatch,
  WorkspaceResult,
  WorkspaceSummary,
} from './service.js'
import { parseIfMatch, revisionEtag } from './http.js'
import {
  BridgeError,
  WORKSPACES_BASE,
  type Method,
  type Reply,
  type RouteContext,
} from './route-types.js'
import { asObject } from './route-parsers.js'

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
  kind: 'list' | 'detail' | 'suggestion' | 'preview' | 'sessions'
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
  const m = /^(w\d{1,6})(\/suggestions|\/preview|\/sessions)?$/.exec(rest)
  if (!m) return null
  const idx = m[1] as string
  if (m[2] === '/suggestions') return { kind: 'suggestion', idx, allowed: ['POST'], write: true }
  if (m[2] === '/preview') return { kind: 'preview', idx, allowed: ['POST'], write: true }
  if (m[2] === '/sessions') return { kind: 'sessions', idx, allowed: ['GET'], write: false }
  return { kind: 'detail', idx, allowed: ['GET', 'PUT', 'DELETE'], write: false }
}

function intParam(raw: string | null, fallback: number): number {
  const n = raw === null || raw.trim() === '' ? NaN : Number(raw)
  return Number.isFinite(n) ? Math.floor(n) : fallback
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
  if (ws.kind === 'sessions') {
    if (typeof service.listWorkspaceSessions !== 'function') throw new BridgeError('GW-E-604', 503)
    const q = ctx.url.searchParams
    const data = service.listWorkspaceSessions(idx, {
      offset: Math.max(0, intParam(q.get('offset'), 0)),
      limit: Math.max(1, intParam(q.get('limit'), 20)),
    })
    if (!data) throw new BridgeError('GW-E-612', 404)
    return { data, etag: '' }
  }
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
