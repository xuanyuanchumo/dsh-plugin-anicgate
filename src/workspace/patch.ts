/**
 * v1.32：工作空间 patch 校验/应用与 profile 体积/收紧判定纯函数域（从 workspace/view.ts 拆分）。
 * 负责 WorkspacePatch 白名单与边界校验、数组整体替换/保留 source·since 的纯应用、4 KB 上限与收紧判定；
 * 不读写 store、不访问宿主；视图组合/预览投影仍位于 view.ts。
 */
import type {
  AutoPullMode,
  WorkspacePatch,
  WorkspaceProfile,
  WorkspaceScope,
} from '../contracts.js'
import type { Config } from '../config.js'
import { canonicalize } from '../util/canonical.js'
import {
  SCOPE_MAX_PLUGINS,
  SCOPE_MAX_TAGS,
  effectiveDeniedLimit,
  effectivePinnedLimit,
  effectiveProfileTextBytesLimit,
  effectiveScopeToolsLimit,
} from '../shared/limits.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { INHERIT_SCOPE } from './types.js'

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
