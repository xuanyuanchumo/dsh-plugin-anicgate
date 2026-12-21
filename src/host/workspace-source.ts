/**
 * v1.17：DSH 宿主工作区只读投影。
 *
 * 官方 `ctx.workspaceRegistry.list()` 返回 `Workspace` 实体（id/path/title/createdAt/updatedAt/sessionIds）。
 * 网关只读取展示所需字段，不创建/修改/删除宿主工作区，也不读取会话正文；`sessionIds.length`
 * 作为宿主侧会话计数（实体 getter 已按 header cwd 过滤）。任何缺失/异常都降级为空列表。
 */

export interface HostWorkspaceFact {
  readonly id: string
  readonly path: string
  readonly title: string
  readonly createdAt?: string
  readonly updatedAt?: string
  readonly sessionCount: number
}

export interface HostWorkspaceSource {
  supported(): boolean
  read(): readonly HostWorkspaceFact[]
}

interface WorkspaceRegistryLike {
  list?: () => readonly unknown[]
}

export interface HostWorkspaceHost {
  workspaceRegistry?: unknown
  get?: (name: string, strict?: boolean) => unknown
}

function resolveRegistry(host: HostWorkspaceHost): WorkspaceRegistryLike | null {
  const usable = (svc: unknown): WorkspaceRegistryLike | null =>
    svc && typeof svc === 'object' && typeof (svc as WorkspaceRegistryLike).list === 'function'
      ? (svc as WorkspaceRegistryLike)
      : null
  // 先走 ctx.get；可选服务直接属性访问在部分 Cordis 版本上可能抛错，单独隔离。
  try {
    if (typeof host.get === 'function') {
      const viaGet = usable(host.get('workspaceRegistry', false))
      if (viaGet) return viaGet
    }
  } catch {
    // 继续尝试直接属性
  }
  try {
    return usable(host.workspaceRegistry)
  } catch {
    return null
  }
}

function cleanIso(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const s = value.trim()
  if (s.length === 0 || s.length > 64) return undefined
  const t = Date.parse(s)
  return Number.isFinite(t) ? s : undefined
}

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const s = value.trim()
  if (s.length === 0) return undefined
  return s.slice(0, max)
}

export function readHostWorkspaces(host: HostWorkspaceHost): HostWorkspaceFact[] {
  const registry = resolveRegistry(host)
  if (!registry?.list) return []
  let rows: readonly unknown[]
  try {
    const out = registry.list()
    if (!Array.isArray(out)) return []
    rows = out
  } catch {
    return []
  }
  const seen = new Set<string>()
  const facts: HostWorkspaceFact[] = []
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as Record<string, unknown>
    const id = cleanText(row.id, 128)
    const path = cleanText(row.path, 2048)
    if (!id || !path || seen.has(id)) continue
    seen.add(id)
    const sessionIds = Array.isArray(row.sessionIds) ? row.sessionIds : []
    const sessionCount = Math.max(0, Math.min(sessionIds.length, 100_000))
    const title = cleanText(row.title, 256) ?? path
    const createdAt = cleanIso(row.createdAt)
    const updatedAt = cleanIso(row.updatedAt)
    facts.push({
      id,
      path,
      title,
      sessionCount,
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    })
  }
  return facts
}

export function createHostWorkspaceSource(host: HostWorkspaceHost): HostWorkspaceSource {
  return {
    supported: () => resolveRegistry(host) !== null,
    read: () => readHostWorkspaces(host),
  }
}
