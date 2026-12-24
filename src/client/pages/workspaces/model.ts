/**
 * v1.30：工作空间页纯数据模型域（从 client/pages/Workspaces.ts 拆分）。
 * 草稿/限制结构、草稿与详情互转、本地同构预览、变更计数与差异行工具；全部为无副作用纯函数/常量。
 */
import { PROFILE_MAX_DENIED } from '../../../shared/limits.js'
import type {
  AutoPullMode,
  WorkspaceDetail,
  WorkspaceDetailTool,
  WorkspaceMode,
  WorkspacePreview,
  WorkspaceScope,
} from '../../types.js'

export interface Draft {
  mode: WorkspaceMode
  scope: WorkspaceScope
  pinned: string[]
  denied: string[]
  autoPullMode: AutoPullMode
}

export interface Limits {
  maxPinned: number
  maxDenied: number
  maxActiveTools: number
  maxActiveTokens: number
  maxBaseTools: number
  allowEmptyBase: boolean
  baseTools: string[]
  applyMode: 'next-session' | 'immediate'
}

export const DEFAULT_LIMITS: Limits = {
  maxPinned: 32,
  maxDenied: PROFILE_MAX_DENIED,
  maxActiveTools: 60,
  maxActiveTokens: 12000,
  maxBaseTools: 24,
  allowEmptyBase: true,
  baseTools: [],
  applyMode: 'next-session',
}
export const ROW_H = 36
export const VIEWPORT_H = 480

export function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function emptyScope(): WorkspaceScope {
  return { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] }
}

export function cloneDraft(d: Draft): Draft {
  return {
    mode: d.mode,
    scope: {
      restrict: d.scope.restrict,
      allowPlugins: [...d.scope.allowPlugins],
      allowTools: [...d.scope.allowTools],
      allowTags: [...d.scope.allowTags],
    },
    pinned: [...d.pinned],
    denied: [...d.denied],
    autoPullMode: d.autoPullMode,
  }
}

export function draftFromDetail(d: WorkspaceDetail): Draft {
  // v1.10：优先使用后端返回的已保存原始配置，避免丢失冲突/不可用/范围外条目以及 inherit 保留配置
  const saved = d.saved
  const scopeSrc = saved?.scope ?? d.scope
  const scope = scopeSrc
    ? {
        restrict: scopeSrc.restrict === true,
        allowPlugins: [...(scopeSrc.allowPlugins ?? [])],
        allowTools: [...(scopeSrc.allowTools ?? [])],
        allowTags: [...(scopeSrc.allowTags ?? [])],
      }
    : emptyScope()
  return {
    mode: d.mode,
    scope,
    pinned: saved
      ? [...saved.pinned]
      : d.tools.filter((x) => x.state === 'pinned').map((x) => x.name),
    denied: saved
      ? [...saved.denied]
      : d.tools.filter((x) => x.state === 'denied').map((x) => x.name),
    autoPullMode: d.autoPull.mode,
  }
}

export function symDiff(a: string[], b: string[]): string[] {
  const setA = new Set(a)
  const setB = new Set(b)
  const out: string[] = []
  for (const x of setA) if (!setB.has(x)) out.push(x)
  for (const x of setB) if (!setA.has(x)) out.push(x)
  return out
}

export function countChanges(base: Draft | null, draft: Draft | null): number {
  if (!base || !draft) return 0
  let n = 0
  if (base.mode !== draft.mode) n += 1
  if (base.autoPullMode !== draft.autoPullMode) n += 1
  if (JSON.stringify(base.scope) !== JSON.stringify(draft.scope)) n += 1
  n += symDiff(base.pinned, draft.pinned).length + symDiff(base.denied, draft.denied).length
  return n
}

export function normalizeScope(s: WorkspaceScope): WorkspaceScope {
  const uniq = (arr: string[]): string[] => Array.from(new Set(arr)).sort()
  return {
    restrict: s.restrict,
    allowPlugins: uniq(s.allowPlugins),
    allowTools: uniq(s.allowTools),
    allowTags: uniq(s.allowTags),
  }
}

export function patchFromDraft(d: Draft): {
  mode: WorkspaceMode
  scope: WorkspaceScope
  pinned: string[]
  denied: string[]
  autoPull: { mode: AutoPullMode }
} {
  return {
    mode: d.mode,
    scope: normalizeScope(d.scope),
    pinned: d.pinned.filter((n) => !d.denied.includes(n)),
    denied: d.denied.filter((n) => !d.pinned.includes(n)),
    autoPull: { mode: d.autoPullMode },
  }
}

export function inDraftScope(tool: WorkspaceDetailTool, scope: WorkspaceScope): boolean {
  if (!scope.restrict) return true
  if (scope.allowTools.includes(tool.name)) return true
  if (tool.pluginId !== null && scope.allowPlugins.includes(tool.pluginId)) return true
  return tool.tags.some((tag) => scope.allowTags.includes(tag))
}

/**
 * 与网关 workspace/view.ts + policy/base.ts 同构的本地预览（纯函数，不落盘）。
 * v1.10：对齐 denied 排除、resolveBase（显式顺序 + hint 候选 + 截断 + allowEmptyBase 兜底）与预算语义。
 */
export function computePreview(
  detail: WorkspaceDetail,
  draft: Draft,
  limits: Limits,
): WorkspacePreview {
  const tools = detail.tools
  const byName = new Map(tools.map((x) => [x.name, x]))
  const active = draft.mode === 'custom'
  const effScope = active ? draft.scope : emptyScope()
  const denied = new Set(active ? draft.denied : [])
  const conflicts: WorkspacePreview['conflicts'] = []

  const allowedNames = new Set<string>()
  for (const tool of tools) {
    if (!tool.available) continue
    if (active && denied.has(tool.name)) continue
    if (!inDraftScope(tool, effScope)) continue
    allowedNames.add(tool.name)
  }

  const pinnedEff: string[] = []
  if (active) {
    for (const name of draft.pinned) {
      const tool = byName.get(name)
      if (!tool) {
        conflicts.push({ tool: name, code: 'TOOL_NOT_IN_POOL' })
        continue
      }
      if (denied.has(name)) {
        conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_DENIED' })
        continue
      }
      if (!inDraftScope(tool, effScope)) {
        conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_OUT_OF_SCOPE' })
        continue
      }
      if (!tool.available) {
        conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_UNAVAILABLE' })
        continue
      }
      if (!pinnedEff.includes(name)) pinnedEff.push(name)
    }
  }

  // v1.20：WorkspaceDetailTool.baseCandidate 直接来自服务端 resolveBase 的最终常驻集
  // （含内部入口、显式 base、hint、progressive autoBase 与 allowEmptyBase 兜底），本地草稿不再复刻规则，
  // 只叠加可用性/范围/禁止筛选，消除 progressive 模式下本地预览与服务端预览漂移。
  const baseSet = tools
    .filter((tool) => tool.baseCandidate === true && tool.available)
    .map((tool) => tool.name)

  const seen = new Set(pinnedEff)
  const seed = [...pinnedEff]
  for (const name of baseSet) {
    if (seen.has(name)) continue
    if (!allowedNames.has(name)) continue
    seed.push(name)
    seen.add(name)
  }
  const baseCount = seed.length - pinnedEff.length
  const seedTokens = seed.reduce((sum, name) => sum + (byName.get(name)?.tokens ?? 0), 0)
  const allTokens = tools.reduce((sum, tool) => sum + (tool.tokens ?? 0), 0)
  if (seed.length > limits.maxActiveTools || seedTokens > limits.maxActiveTokens) {
    conflicts.push({ tool: '*', code: 'WORKSPACE_PINNED_OVER_BUDGET' })
  }
  const eligibleCount = Math.max(0, allowedNames.size - pinnedEff.length - baseCount)
  let unmatched = { plugins: [] as string[], tools: [] as string[], tags: [] as string[] }
  if (active && draft.scope.restrict) {
    const pluginIds = new Set<string>()
    const tags = new Set<string>()
    for (const tool of tools) {
      if (tool.pluginId) pluginIds.add(tool.pluginId)
      for (const tag of tool.tags) tags.add(tag)
    }
    const uniq = (arr: string[]): string[] => Array.from(new Set(arr))
    unmatched = {
      plugins: uniq(draft.scope.allowPlugins).filter((p) => !pluginIds.has(p)),
      tools: uniq(draft.scope.allowTools).filter((n) => !byName.has(n)),
      tags: uniq(draft.scope.allowTags).filter((tag) => !tags.has(tag)),
    }
  }
  const deniedCount = active
    ? tools.filter((tool) => denied.has(tool.name) && tool.available).length
    : 0
  return {
    pinnedCount: pinnedEff.length,
    deniedCount,
    eligibleCount,
    seedCount: seed.length,
    seedTokens,
    allTokens,
    savedRatio: allTokens > 0 ? Math.round((1 - seedTokens / allTokens) * 1000) / 1000 : 0,
    conflicts,
    unmatched,
  }
}

export type Uniform = 'eligible' | 'pinned' | 'denied' | 'mixed'

export function groupStateOf(tools: WorkspaceDetailTool[], draft: Draft): Uniform {
  if (tools.length === 0) return 'eligible'
  let pinned = 0
  let denied = 0
  for (const tool of tools) {
    if (draft.denied.includes(tool.name)) denied += 1
    else if (draft.pinned.includes(tool.name)) pinned += 1
  }
  if (pinned === tools.length) return 'pinned'
  if (denied === tools.length) return 'denied'
  if (pinned === 0 && denied === 0) return 'eligible'
  return 'mixed'
}

export function stateOf(name: string, draft: Draft): 'eligible' | 'pinned' | 'denied' {
  if (draft.denied.includes(name)) return 'denied'
  if (draft.pinned.includes(name)) return 'pinned'
  return 'eligible'
}

export interface VRow {
  kind: 'group' | 'tool'
  plugin: string
  groupSize: number
  tool?: WorkspaceDetailTool
}

export function draftDiff(
  base: Draft,
  draft: Draft,
): Array<{ field: string; before: string; after: string }> {
  const out: Array<{ field: string; before: string; after: string }> = []
  const push = (field: string, a: unknown, b: unknown): void => {
    const sa = JSON.stringify(a)
    const sb = JSON.stringify(b)
    if (sa !== sb) out.push({ field, before: sa, after: sb })
  }
  push('mode', base.mode, draft.mode)
  push('scope', base.scope, draft.scope)
  push('pinned', base.pinned, draft.pinned)
  push('denied', base.denied, draft.denied)
  push('autoPull.mode', base.autoPullMode, draft.autoPullMode)
  return out
}
