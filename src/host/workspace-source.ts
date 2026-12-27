/**
 * v1.17：DSH 宿主工作区只读投影。
 * v1.38：兼容工作空间 v3 实体（defaultEnvironmentId + workspaceRegistry.environments.mainDirectory）
 * 与旧版 `path` 字段；同时只读提取有序会话成员（仅 sessionRef + 预设元数据，不保留原始 sessionId/路径）。
 *
 * 官方 `ctx.workspaceRegistry.list()` 返回 `Workspace` 实体；网关不创建/修改/删除宿主工作区，
 * 也不读取会话正文。任何缺失/异常都按局部降级为空，不影响策略运行。
 */
import { sessionRefOf } from '../shared/session-ref.js'

/** 单个宿主工作区会话成员投影（不透明引用 + 可选预设/创建时间）。 */
export interface HostSessionFact {
  readonly ref: string
  readonly presetId?: string
  readonly createdAt?: string
}

export interface HostWorkspaceFact {
  readonly id: string
  readonly path: string
  readonly title: string
  readonly createdAt?: string
  readonly updatedAt?: string
  readonly sessionCount: number
  /** 有序成员列表（受上限保护；完整成员数见 sessionCount）。 */
  readonly sessions?: readonly HostSessionFact[]
}

export interface HostWorkspaceSource {
  supported(): boolean
  read(): readonly HostWorkspaceFact[]
}

interface WorkspaceEnvironmentsLike {
  mainDirectory?: (id: string) => unknown
}

interface WorkspaceRegistryLike {
  list?: () => readonly unknown[]
  environments?: unknown
}

export interface HostWorkspaceHost {
  workspaceRegistry?: unknown
  get?: (name: string, strict?: boolean) => unknown
}

export const HOST_WORKSPACE_SESSION_FACT_MAX = 2000
const PRESET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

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

function pathFromResult(value: unknown): string | undefined {
  if (typeof value === 'string') return cleanText(value, 2048)
  if (!value || typeof value !== 'object') return undefined
  const rec = value as Record<string, unknown>
  for (const key of ['path', 'cwd', 'uri', 'href'] as const) {
    const v = cleanText(rec[key], 2048)
    if (v) return v
  }
  return undefined
}

/** 解析宿主工作区主目录：优先 v3 环境服务，回退旧版 `path`；失败返回 undefined。 */
function resolveMainDirectory(
  registry: WorkspaceRegistryLike,
  row: Record<string, unknown>,
): string | undefined {
  const legacy = cleanText(row.path, 2048)
  if (legacy) return legacy
  const envId = cleanText(row.defaultEnvironmentId, 128)
  if (!envId) return undefined
  try {
    const environments = registry.environments as WorkspaceEnvironmentsLike | undefined
    if (environments && typeof environments.mainDirectory === 'function') {
      const resolved = pathFromResult(environments.mainDirectory(envId))
      if (resolved) return resolved
    }
  } catch {
    // 环境服务不可用/该工作区无环境记录：按缺失降级
  }
  return pathFromResult(row.mainDirectory)
}

function readSessionMembers(row: Record<string, unknown>): {
  sessionCount: number
  sessions: HostSessionFact[]
} {
  const declaredIds = Array.isArray(row.sessionIds) ? row.sessionIds : []
  let headers: readonly unknown[] | null = null
  try {
    if (typeof row.getSessionHeaders === 'function') {
      const out = (row.getSessionHeaders as () => unknown)()
      if (Array.isArray(out)) headers = out
    }
  } catch {
    headers = null
  }
  const sessions: HostSessionFact[] = []
  const seen = new Set<string>()
  let totalCount = 0
  const pushSession = (idRaw: unknown, presetRaw: unknown, createdRaw: unknown): void => {
    if (typeof idRaw !== 'string') return
    const ref = sessionRefOf(idRaw)
    if (!ref || seen.has(ref)) return
    seen.add(ref)
    if (totalCount < 100_000) totalCount += 1
    if (sessions.length >= HOST_WORKSPACE_SESSION_FACT_MAX) return
    const preset = cleanText(presetRaw, 64)
    const createdAt = cleanIso(createdRaw)
    sessions.push({
      ref,
      ...(preset && PRESET_ID_RE.test(preset) ? { presetId: preset } : {}),
      ...(createdAt ? { createdAt } : {}),
    })
  }
  if (headers !== null) {
    for (const h of headers) {
      if (!h || typeof h !== 'object') continue
      const rec = h as Record<string, unknown>
      const origin = cleanText(rec.origin, 16)
      if (origin === 'subagent' || origin === 'side') continue
      pushSession(rec.id, rec.agentPreset ?? rec.presetId, rec.createdAt)
    }
  } else {
    for (const id of declaredIds) pushSession(id, undefined, undefined)
    // 旧宿主无成员明细：保持 v1.17 口径（声明数量上限 100000），成员投影仅保留有效字符串 id。
    totalCount = Math.min(declaredIds.length, 100_000)
  }
  return { sessionCount: totalCount, sessions }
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
    if (!id || seen.has(id)) continue
    const path = resolveMainDirectory(registry, row)
    if (!path) continue
    seen.add(id)
    const { sessionCount, sessions } = readSessionMembers(row)
    const title = cleanText(row.title, 256) ?? path
    const createdAt = cleanIso(row.createdAt)
    const updatedAt = cleanIso(row.updatedAt)
    facts.push({
      id,
      path,
      title,
      sessionCount,
      sessions,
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
