import type {
  AutoPullMode,
  WorkspaceConflict,
  WorkspaceDetail,
  WorkspaceDetailTool,
  WorkspaceMode,
  WorkspacePatch,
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
import {
  SCOPE_MAX_PLUGINS,
  SCOPE_MAX_TAGS,
  effectiveDeniedLimit,
  effectivePinnedLimit,
  effectiveProfileTextBytesLimit,
  effectiveScopeToolsLimit,
} from '../shared/limits.js'
import { resolveBase } from '../policy/base.js'
import { isManualOnly, isProgressive } from '../pool/derive.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { cmpStr, dedupe } from '../util/text.js'
import { INHERIT_SCOPE, type WorkspaceIndexEntry, type WorkspaceView } from './types.js'

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/
const TAG_RE = /^[a-z][a-z0-9-]{0,31}$/
const SCOPE_KEYS = ['restrict', 'allowPlugins', 'allowTools', 'allowTags']
const PATCH_KEYS = [
  'displayName',
  'mode',
  'scope',
  'pinned',
  'denied',
  'autoPull',
  'clearSuppressed',
]

export function cloneScope(scope: WorkspaceScope): WorkspaceScope {
  return {
    restrict: scope.restrict,
    allowPlugins: [...scope.allowPlugins],
    allowTools: [...scope.allowTools],
    allowTags: [...scope.allowTags],
  }
}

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

export interface PatchValidation {
  ok: boolean
  message?: string
  patch?: WorkspacePatch
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function validateStringList(
  v: unknown,
  path: string,
  max: number,
  maxLen: number,
  pattern?: RegExp,
  patternMessage?: string,
): { ok: boolean; list?: string[]; message?: string } {
  if (!Array.isArray(v)) return { ok: false, message: `${path}: expected string array` }
  const out: string[] = []
  for (const item of v) {
    if (
      typeof item !== 'string' ||
      item.length === 0 ||
      item.length > maxLen ||
      // eslint-disable-next-line no-control-regex
      /[\u0000-\u001f\u007f]/.test(item)
    )
      return { ok: false, message: `${path}: invalid item` }
    if (pattern && !pattern.test(item))
      return { ok: false, message: patternMessage ?? `${path}: invalid item` }
    if (!out.includes(item)) out.push(item)
    if (out.length > max) return { ok: false, message: `${path}: too many items` }
  }
  return { ok: true, list: out }
}

/** 校验 WorkspacePatch 白名单与边界（错误信息仅含字段路径，不回显值）。 */
export function validatePatch(input: unknown, cfg: Config, poolSize = 0): PatchValidation {
  if (!isRecord(input)) return { ok: false, message: 'patch: expected object' }
  for (const key of Object.keys(input)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype')
      return { ok: false, message: 'patch: forbidden key' }
    if (!PATCH_KEYS.includes(key)) return { ok: false, message: `patch.${key}: unknown field` }
  }
  const patch: WorkspacePatch = {}
  if (input.displayName !== undefined) {
    if (
      typeof input.displayName !== 'string' ||
      input.displayName.length > 128 ||
      // eslint-disable-next-line no-control-regex
      /[\u0000-\u001f\u007f]/.test(input.displayName)
    )
      return { ok: false, message: 'patch.displayName: invalid' }
    patch.displayName = input.displayName.trim()
  }
  if (input.mode !== undefined) {
    if (input.mode !== 'inherit' && input.mode !== 'custom')
      return { ok: false, message: 'patch.mode: invalid' }
    patch.mode = input.mode
  }
  if (input.scope !== undefined) {
    if (!isRecord(input.scope)) return { ok: false, message: 'patch.scope: expected object' }
    for (const k of Object.keys(input.scope)) {
      if (!SCOPE_KEYS.includes(k)) return { ok: false, message: `patch.scope.${k}: unknown field` }
    }
    const restrict = input.scope.restrict
    if (restrict !== undefined && typeof restrict !== 'boolean')
      return { ok: false, message: 'patch.scope.restrict: expected boolean' }
    const plugins = validateStringList(
      input.scope.allowPlugins ?? [],
      'patch.scope.allowPlugins',
      SCOPE_MAX_PLUGINS,
      64,
      PLUGIN_ID_RE,
      'patch.scope.allowPlugins: invalid plugin id',
    )
    const tools = validateStringList(
      input.scope.allowTools ?? [],
      'patch.scope.allowTools',
      effectiveScopeToolsLimit(poolSize),
      64,
      TOOL_NAME_RE,
      'patch.scope.allowTools: invalid tool name',
    )
    const tags = validateStringList(
      input.scope.allowTags ?? [],
      'patch.scope.allowTags',
      SCOPE_MAX_TAGS,
      32,
      TAG_RE,
      'patch.scope.allowTags: invalid tag',
    )
    if (!plugins.ok) return { ok: false, message: plugins.message }
    if (!tools.ok) return { ok: false, message: tools.message }
    if (!tags.ok) return { ok: false, message: tags.message }
    const scope: WorkspaceScope = {
      restrict: restrict === true,
      allowPlugins: plugins.list!,
      allowTools: tools.list!,
      allowTags: tags.list!,
    }
    if (
      scope.restrict &&
      scope.allowPlugins.length + scope.allowTools.length + scope.allowTags.length === 0
    ) {
      return { ok: false, message: 'patch.scope: restrict requires at least one allow entry' }
    }
    patch.scope = scope
  }
  for (const field of ['pinned', 'denied'] as const) {
    if (input[field] === undefined) continue
    const res = validateStringList(
      input[field],
      `patch.${field}`,
      field === 'pinned'
        ? effectivePinnedLimit(cfg.workspace.maxPinnedTools, poolSize)
        : effectiveDeniedLimit(cfg.workspace.maxDeniedTools, poolSize),
      64,
      TOOL_NAME_RE,
      `patch.${field}: invalid tool name`,
    )
    if (!res.ok) return { ok: false, message: res.message }
    patch[field] = res.list!
  }
  if (input.autoPull !== undefined) {
    if (!isRecord(input.autoPull)) return { ok: false, message: 'patch.autoPull: expected object' }
    for (const k of Object.keys(input.autoPull)) {
      if (k !== 'mode') return { ok: false, message: `patch.autoPull.${k}: unknown field` }
    }
    if (input.autoPull.mode !== undefined) {
      if (
        input.autoPull.mode !== 'off' &&
        input.autoPull.mode !== 'suggest' &&
        input.autoPull.mode !== 'auto'
      ) {
        return { ok: false, message: 'patch.autoPull.mode: invalid' }
      }
      patch.autoPull = { mode: input.autoPull.mode }
    } else {
      patch.autoPull = {}
    }
  }
  if (input.clearSuppressed !== undefined) {
    if (typeof input.clearSuppressed !== 'boolean')
      return { ok: false, message: 'patch.clearSuppressed: expected boolean' }
    patch.clearSuppressed = input.clearSuppressed
  }
  return { ok: true, patch }
}

export interface ApplyPatchContext {
  key: string
  roots: string[]
  now: number
  defaultAutoPullMode: AutoPullMode
}

/** 纯函数应用 patch（12 A13 第 [1][3] 步）：数组整体替换、保留已有条目的 source/since。 */
export function applyWorkspacePatch(
  current: WorkspaceProfile | null,
  patch: WorkspacePatch,
  ctx: ApplyPatchContext,
): WorkspaceProfile {
  const prev: WorkspaceProfile = current ?? {
    schemaVersion: 1,
    key: ctx.key,
    roots: [...ctx.roots],
    mode: 'custom',
    scope: cloneScope(INHERIT_SCOPE),
    pinned: [],
    denied: [],
    suppressed: [],
    suggestions: [],
    autoPull: { mode: ctx.defaultAutoPullMode },
    revision: 0,
    updatedAt: ctx.now,
  }
  const next: WorkspaceProfile = {
    ...prev,
    roots: [...prev.roots],
    scope: cloneScope(prev.scope),
    pinned: prev.pinned.map((p) => ({ ...p })),
    denied: prev.denied.map((d) => ({ ...d })),
    suppressed: prev.suppressed.map((s) => ({ ...s })),
    suggestions: prev.suggestions.map((s) => ({ ...s })),
    autoPull: { ...prev.autoPull },
    revision: prev.revision + 1,
    updatedAt: ctx.now,
  }
  if (patch.displayName !== undefined) {
    if (patch.displayName === '') delete next.displayName
    else next.displayName = patch.displayName
  }
  if (patch.mode !== undefined) next.mode = patch.mode
  if (patch.scope !== undefined) next.scope = cloneScope(patch.scope)
  if (patch.pinned !== undefined) {
    const prevByTool = new Map(prev.pinned.map((p) => [p.tool, p]))
    next.pinned = patch.pinned.map((tool) => {
      const old = prevByTool.get(tool)
      return old ? { ...old } : { tool, source: 'manual', since: ctx.now }
    })
  }
  if (patch.denied !== undefined) {
    const prevByTool = new Map(prev.denied.map((d) => [d.tool, d]))
    next.denied = patch.denied.map(
      (tool) => prevByTool.get(tool) ?? { tool, source: 'manual', since: ctx.now },
    )
  }
  if (patch.autoPull?.mode !== undefined) next.autoPull.mode = patch.autoPull.mode
  if (patch.clearSuppressed) next.suppressed = []
  return next
}

export function isProfileTooLarge(profile: WorkspaceProfile): boolean {
  return canonicalize(profile).length > effectiveProfileTextBytesLimit()
}

/** 收紧判定：新增 denied ∪ scope 缩小 ∪ 删除（相对该 profile 上一版本）；仅此需下一步对账移除。 */
export function isTightening(
  prev: WorkspaceProfile | null,
  next: WorkspaceProfile | null,
): boolean {
  if (next === null) return true
  if (prev === null)
    return next.mode === 'custom' && (next.denied.length > 0 || next.scope.restrict)
  const prevDenied = new Set(prev.denied.map((d) => d.tool))
  for (const d of next.denied) if (!prevDenied.has(d.tool)) return true
  if (next.mode === 'custom') {
    const prevCustom = prev.mode === 'custom'
    const a = prevCustom ? prev.scope : INHERIT_SCOPE
    const b = next.scope
    // v1.9：inherit（全允许）→ custom + restrict 也是范围收紧；旧实现只看 prev 为 custom，导致漏判
    if (!prevCustom && b.restrict) return true
    if (prevCustom && !a.restrict && b.restrict) return true
    if (b.restrict) {
      for (const t of a.allowTools) if (!b.allowTools.includes(t)) return true
      for (const p of a.allowPlugins) if (!b.allowPlugins.includes(p)) return true
      for (const tag of a.allowTags) if (!b.allowTags.includes(tag)) return true
    }
  }
  return false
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
