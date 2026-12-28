/** v1.42：宿主工作目录事实读取（从 core-policy 拆分的纯读取域，隔离宿主异常与多会话串扰）。 */
import type { AgentLike } from './core-helpers.js'

export interface WorkspaceFactRead {
  raw: string | null
  source: 'workingDirectory' | 'sessionHeader' | 'none'
  hostId?: string
}

export function readWorkspaceFactFromHost(
  agent: AgentLike,
  onReadError?: () => void,
): WorkspaceFactRead {
  try {
    const session = agent.session
    const svc = (agent.ctx?.get?.('workingDirectory', false) ?? undefined) as
      | { get?: (s: unknown) => unknown; host?: (s: unknown) => unknown }
      | undefined
    if (svc && session) {
      let hostId: string | undefined
      let remoteCwd: string | null = null
      let hostSelected = false
      // v1.10（KB working-directory）：host(session) 返回 { id, cwd }，远程主机时项目发现应以 host.cwd 为准
      try {
        const host = typeof svc.host === 'function' ? svc.host(session) : undefined
        if (typeof host === 'string' && host.length > 0) hostId = host
        else if (host && typeof host === 'object') {
          hostSelected = true
          const h = host as { id?: unknown; cwd?: unknown }
          if (typeof h.id === 'string' && h.id.length > 0) hostId = h.id
          if (typeof h.cwd === 'string' && h.cwd.length > 0) remoteCwd = h.cwd
        }
      } catch {
        // host 读取失败按本地处理
      }
      let raw: string | null = remoteCwd
      // v1.11：host() 已选中远程宿主但缺少 cwd 时，不得回退到本地 svc.get 路径，避免把本地目录错绑到远程 hostId
      if (raw === null && !hostSelected && typeof svc.get === 'function') {
        const got = svc.get(session)
        if (typeof got === 'string') raw = got
        else if (got && typeof got === 'object') {
          const g = got as Record<string, unknown>
          if (typeof g.path === 'string') raw = g.path
          else if (typeof g.cwd === 'string') raw = g.cwd
          else if (typeof g.uri === 'string') raw = g.uri
          else if (typeof g.href === 'string') raw = g.href
        }
      }
      if (raw) {
        return { raw, source: 'workingDirectory', ...(hostId ? { hostId } : {}) }
      }
      if (hostSelected) return { raw: null, source: 'none' }
    }
  } catch {
    onReadError?.()
  }
  const cwd = agent.session?.header?.cwd
  if (typeof cwd === 'string' && cwd.length > 0) return { raw: cwd, source: 'sessionHeader' }
  return { raw: null, source: 'none' }
}
