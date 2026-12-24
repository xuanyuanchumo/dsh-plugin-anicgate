import type {
  AutoPullMode,
  WorkspaceConflict,
  WorkspaceDetail,
  WorkspaceDetailTool,
  WorkspaceMode,
  WorkspacePreview,
  WorkspaceProfile,
  WorkspaceScope,
  WorkspaceSummary,
  WorkspaceToolState,
} from '../contracts.js'
import type { Config } from '../config.js'
import type { PoolSnapshot, ToolRecord } from '../model/types.js'
import { canonicalize } from '../util/canonical.js'
import { sha256Hex } from '../cache/sha256.js'
import { resolveBase } from '../policy/base.js'
import { isManualOnly, isProgressive } from '../pool/derive.js'
import { cmpStr, dedupe } from '../util/text.js'
import { INHERIT_SCOPE, type WorkspaceIndexEntry, type WorkspaceView } from './types.js'
import { cloneScope } from './patch.js'
export {
  applyWorkspacePatch,
  cloneScope,
  isProfileTooLarge,
  isTightening,
  validatePatch,
  type ApplyPatchContext,
  type PatchValidation,
} from './patch.js'

export function inScope(
  rec: Pick<ToolRecord, 'name' | 'pluginId' | 'tags'>,
  scope: WorkspaceScope,
): boolean {
  if (!scope.restrict) return true
  if (scope.allowTools.includes(rec.name)) return true
  if (rec.pluginId !== null && scope.allowPlugins.includes(rec.pluginId)) return true
  return rec.tags.some((tag) => scope.allowTags.includes(tag))
}

const viewCache = new Map<string, WorkspaceView>()

function cachePut(key: string, view: WorkspaceView): WorkspaceView {
  if (viewCache.size >= 128) {
    const first = viewCache.keys().next().value
    if (first !== undefined) viewCache.delete(first)
  }
  viewCache.set(key, view)
  return view
}

/** 测试辅助：清空视图缓存。 */
export function clearViewCache(): void {
  viewCache.clear()
}

/**
 * 工作空间视图合成（12 A12，纯函数）：`seed = ((P(w) ∪ B) ∩ P_av) ∩ E(w)`。
 * `mode='inherit'`（或缺省）时等价于 inherit 全量允许 + 无 pinned/denied。
 */
export function composeWorkspaceView(
  index: string | null,
  prof: WorkspaceProfile | null,
  storeRevision: number,
  pool: PoolSnapshot,
  cfg: Config,
): WorkspaceView {
  const cfgSig = `${cfg.admissionPolicy ?? 'open'}|${cfg.maxBaseTools}|${cfg.allowEmptyBase}|${cfg.baseTools.join(',')}|${cfg.maxActiveTools}|${cfg.maxActiveTokens}`
  // 缓存键必须包含 profile 内容摘要：storeRevision 由管理器单调递增，但测试/预览可能合成同 revision 不同内容的 profile
  const profSig = prof ? sha256Hex(canonicalize(prof)).slice(0, 16) : '-'
  const cacheKey = `${index ?? 'inherit'}|${prof?.key ?? '-'}|${prof?.revision ?? 0}|${profSig}|${storeRevision}|${pool.version}|${pool.signature}|${cfgSig}`
  const hit = viewCache.get(cacheKey)
  if (hit) return hit

  const active = prof !== null && prof.mode === 'custom'
  const pinnedRaw = active ? dedupe(prof.pinned.map((p) => p.tool)) : []
  const deniedRaw = new Set<string>(active ? prof.denied.map((d) => d.tool) : [])
  const scope: WorkspaceScope = active ? prof.scope : INHERIT_SCOPE

  const allowed = new Set<string>()
  const denied = new Set<string>()
  for (const rec of pool.available) {
    if (active && deniedRaw.has(rec.name)) {
      denied.add(rec.name)
      continue
    }
    if (inScope(rec, scope)) allowed.add(rec.name)
  }

  // 冲突：TOOL_NOT_IN_POOL / PINNED_DENIED / OUT_OF_SCOPE / UNAVAILABLE
  const conflicts: WorkspaceConflict[] = []
  const pinnedEff: string[] = []
  const seen = new Set<string>()
  for (const name of pinnedRaw) {
    const rec = pool.byName.get(name)
    if (!rec) {
      conflicts.push({ tool: name, code: 'TOOL_NOT_IN_POOL' })
      continue
    }
    if (deniedRaw.has(name)) {
      conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_DENIED' })
      continue
    }
    if (!inScope(rec, scope)) {
      conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_OUT_OF_SCOPE' })
      continue
    }
    if (rec.availability !== null && !rec.availability.available) {
      conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_UNAVAILABLE' })
      continue
    }
    if (!seen.has(name)) {
      pinnedEff.push(name)
      seen.add(name)
    }
  }

  const seed: string[] = [...pinnedEff]
  const baseExcluded: string[] = []
  // 基础可用集 B 与 policy/base.ts 同源：(config.baseTools ∪ hints.baseCandidate) ∩ P_av，按池稳定序截断
  const { baseSet } = resolveBase(pool, cfg)
  for (const name of baseSet) {
    if (seen.has(name)) continue
    if (active && !allowed.has(name)) {
      baseExcluded.push(name)
      continue
    }
    seed.push(name)
    seen.add(name)
  }

  const tokensOf = (names: readonly string[]): number =>
    names.reduce((s, n) => s + (pool.byName.get(n)?.tokens ?? 0), 0)
  const seedTokens = tokensOf(seed)
  const allTokens = pool.totalTokens
  const overBudget =
    cfg.admissionPolicy === 'legacy-cap' &&
    (seed.length > cfg.maxActiveTools || seedTokens > cfg.maxActiveTokens)
  if (overBudget) conflicts.push({ tool: '*', code: 'WORKSPACE_PINNED_OVER_BUDGET' })

  const unmatched = { plugins: [] as string[], tools: [] as string[], tags: [] as string[] }
  if (active && scope.restrict) {
    const pluginIds = new Set<string>()
    const tags = new Set<string>()
    for (const rec of pool.all) {
      if (rec.pluginId) pluginIds.add(rec.pluginId)
      for (const t of rec.tags) tags.add(t)
    }
    unmatched.plugins = dedupe(scope.allowPlugins).filter((id) => !pluginIds.has(id))
    unmatched.tools = dedupe(scope.allowTools).filter((n) => !pool.byName.has(n))
    unmatched.tags = dedupe(scope.allowTags).filter((t) => !tags.has(t))
  }

  const view: WorkspaceView = {
    index,
    key: prof?.key ?? null,
    mode: prof?.mode ?? 'inherit',
    revision: prof?.revision ?? 0,
    pinnedEff,
    denied,
    allowed,
    seed,
    seedTokens,
    allTokens,
    savedRatio: allTokens > 0 ? Math.round((1 - seedTokens / allTokens) * 1000) / 1000 : 0,
    overBudget,
    conflicts,
    unmatched,
    baseExcluded,
  }
  return cachePut(cacheKey, view)
}

/**
 * v1.13：按“收紧即时、放宽下个会话”合成会话有效视图（P-07/U-12）。
 * 冻结视图保留上次快照生效的允许/禁止与常驻；当前视图新增的收紧立即生效，
 * 而冻结时已存在但被旧策略排除的工具（范围放宽/解除禁止）继续阻塞到新会话。
 * 冻结之后新注册/新可用的工具不在 frozenAvailable 中，按当前策略正常参与筛选。
 */
export function mergeDeferredWorkspaceView(
  frozen: WorkspaceView,
  current: WorkspaceView,
  frozenAvailable: ReadonlySet<string>,
  pool: PoolSnapshot,
  cfg: Config,
): WorkspaceView {
  if (current.mode !== 'custom') return current
  const allowed = new Set<string>()
  for (const n of current.allowed) {
    if (frozenAvailable.has(n) && !frozen.allowed.has(n)) continue
    allowed.add(n)
  }
  const denied = new Set<string>(current.denied)
  for (const n of frozen.denied) {
    if (pool.availableNames.has(n)) denied.add(n)
  }
  for (const n of denied) allowed.delete(n)

  const pinnedEff: string[] = []
  for (const n of frozen.pinnedEff) {
    if (denied.has(n) || !allowed.has(n)) continue
    const rec = pool.byName.get(n)
    if (!rec || !rec.registered) continue
    if (rec.availability !== null && !rec.availability.available) continue
    if (!pinnedEff.includes(n)) pinnedEff.push(n)
  }

  const { baseSet } = resolveBase(pool, cfg)
  const seed: string[] = [...pinnedEff]
  const seen = new Set<string>(pinnedEff)
  const baseExcluded: string[] = []
  for (const name of baseSet) {
    if (seen.has(name)) continue
    if (!allowed.has(name)) {
      baseExcluded.push(name)
      continue
    }
    seed.push(name)
    seen.add(name)
  }
  const tokensOf = (names: readonly string[]): number =>
    names.reduce((s, n) => s + (pool.byName.get(n)?.tokens ?? 0), 0)
  const seedTokens = tokensOf(seed)
  const allTokens = pool.totalTokens
  return {
    ...current,
    pinnedEff,
    denied,
    allowed,
    seed,
    seedTokens,
    allTokens,
    savedRatio: allTokens > 0 ? Math.round((1 - seedTokens / allTokens) * 1000) / 1000 : 0,
    overBudget:
      cfg.admissionPolicy === 'legacy-cap' &&
      (seed.length > cfg.maxActiveTools || seedTokens > cfg.maxActiveTokens),
    baseExcluded,
  }
}

/** 视图 → WorkspacePreview（04 §3.3 / 12 A17）。 */
export function projectPreview(view: WorkspaceView): WorkspacePreview {
  const pinned = new Set(view.pinnedEff)
  const baseCount = view.seed.filter((n) => !pinned.has(n)).length
  return {
    pinnedCount: view.pinnedEff.length,
    deniedCount: view.denied.size,
    eligibleCount: Math.max(0, view.allowed.size - view.pinnedEff.length - baseCount),
    seedCount: view.seed.length,
    seedTokens: view.seedTokens,
    allTokens: view.allTokens,
    savedRatio: view.savedRatio,
    conflicts: view.conflicts.map((c) => ({ ...c })),
    unmatched: {
      plugins: [...view.unmatched.plugins],
      tools: [...view.unmatched.tools],
      tags: [...view.unmatched.tags],
    },
  }
}

export function projectSummary(
  entry: WorkspaceIndexEntry,
  prof: WorkspaceProfile | null,
  view: WorkspaceView,
  sessionCount: number,
): WorkspaceSummary {
  const summary: WorkspaceSummary = {
    index: entry.index,
    displayName: entry.displayName,
    pathTail: entry.pathTail,
    configured: entry.configured,
    mode: prof?.mode ?? 'inherit',
    revision: prof?.revision ?? 0,
    sessionCount,
    pinnedCount: view.pinnedEff.length,
    deniedCount: view.denied.size,
    pendingSuggestions: prof?.suggestions.length ?? 0,
  }
  if (entry.hostId !== undefined) summary.hostId = entry.hostId
  if (entry.hostWorkspace !== undefined) summary.hostWorkspace = { ...entry.hostWorkspace }
  return summary
}

export interface UsageWindowRow {
  calls: number
  sessions: number
}

export function projectDetail(
  entry: WorkspaceIndexEntry,
  prof: WorkspaceProfile | null,
  view: WorkspaceView,
  pool: PoolSnapshot,
  cfg: Config,
  usage: ReadonlyMap<string, UsageWindowRow>,
  sessionCount: number,
): WorkspaceDetail {
  const summary = projectSummary(entry, prof, view, sessionCount)
  const scope = prof !== null && prof.mode === 'custom' ? prof.scope : INHERIT_SCOPE
  const suggestionMap = new Map((prof?.suggestions ?? []).map((s) => [s.tool, s]))
  const baseSet = new Set(resolveBase(pool, cfg).baseSet)
  const progressive = isProgressive(cfg)
  const tools: WorkspaceDetailTool[] = pool.all.map((rec) => {
    const state: WorkspaceToolState = view.denied.has(rec.name)
      ? 'denied'
      : view.pinnedEff.includes(rec.name)
        ? 'pinned'
        : 'eligible'
    const row: WorkspaceDetailTool = {
      name: rec.name,
      pluginId: rec.pluginId,
      managed: rec.manifestStatus === 'managed',
      available: rec.availability === null || rec.availability.available,
      tokens: rec.tokens,
      tags: [...rec.tags],
      state,
      eligibleByScope: inScope(rec, scope),
      baseCandidate: baseSet.has(rec.name),
      unlockPolicy: isManualOnly(rec, cfg) ? 'manual' : 'auto',
      ...(rec.manifestStatus !== 'managed' && progressive ? { inferred: true } : {}),
      callsInWindow: usage.get(rec.name)?.calls ?? 0,
      sessionsInWindow: usage.get(rec.name)?.sessions ?? 0,
    }
    const sg = suggestionMap.get(rec.name)
    if (sg) row.suggestion = { calls: sg.calls, sessions: sg.sessions }
    return row
  })
  const saved: WorkspaceDetail['saved'] =
    prof !== null
      ? {
          scope: cloneScope(prof.scope),
          pinned: dedupe(prof.pinned.map((p) => p.tool)),
          denied: dedupe(prof.denied.map((d) => d.tool)),
        }
      : undefined
  return {
    ...summary,
    tools,
    scope: cloneScope(scope),
    ...(saved ? { saved } : {}),
    autoPull: {
      mode: (prof?.autoPull.mode ?? cfg.workspace.autoPull.mode) as AutoPullMode,
      effective: {
        minCalls: cfg.workspace.autoPull.minCalls,
        minSessions: cfg.workspace.autoPull.minSessions,
        windowDays: cfg.workspace.autoPull.windowDays,
        cooldownDays: cfg.workspace.autoPull.cooldownDays,
        maxPerWeek: cfg.workspace.autoPull.maxPerWeek,
        idleDemoteDays: cfg.workspace.autoPull.idleDemoteDays,
      },
    },
    preview: projectPreview(view),
  }
}

export function sortProfilesByIndex(entries: WorkspaceIndexEntry[]): WorkspaceIndexEntry[] {
  const configured = entries
    .filter((e) => e.configured)
    .sort(
      (a, b) =>
        cmpStr(a.displayName, b.displayName) ||
        cmpStr(a.pathTail, b.pathTail) ||
        cmpStr(a.key, b.key),
    )
  const observed = entries
    .filter((e) => !e.configured)
    .sort((a, b) => cmpStr(a.pathTail, b.pathTail) || cmpStr(a.key, b.key))
  return [...configured, ...observed]
}

export function modeOrDefault(mode: WorkspaceMode | undefined): WorkspaceMode {
  return mode === 'inherit' ? 'inherit' : 'custom'
}
