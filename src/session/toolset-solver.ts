/**
 * v1.38/v1.39：会话级最小工具集求解纯函数域。
 *
 * 继承默认：不启用会话覆盖时的 resolveBase 结果（含内部入口；工作空间策略另行叠加）。
 * 自定义（delta）：mode='custom' 时在继承默认上做 remove/add：
 *   B_eff = ((B_inherit ∪ Added) \ (Removed \ Internal)) ∩ E(w) \ Deny(w) \ unavailable
 * 不变量：
 *   - Internal 永不可移除/不可被覆盖；
 *   - Added 必须位于会话预设可见域、工作空间允许范围、未被工作空间禁止且可用；
 *   - Removed 只能作用于继承默认或工作空间常驻中的非内部工具（可让本会话不再常驻）；
 *   - 冲突不进入生效集，并在 conflicts/tools 中显式反馈。
 */
import type {
  SessionToolItem,
  SessionToolOrigin,
  SessionToolsetConflict,
  SessionToolsetConflictCode,
  SessionToolsetEffective,
  SessionToolsetInherited,
  SessionToolsetOverrideView,
  SessionToolState,
} from '../contracts.js'
import type { Config } from '../config.js'
import type { PoolSnapshot } from '../model/types.js'
import { resolveBase } from '../policy/base.js'
import type { WorkspaceView } from '../workspace/types.js'
import { cmpStr } from '../util/text.js'
import { SESSION_TOOL_DETAIL_MAX } from '../shared/limits.js'

export interface SessionToolsetSolveInput {
  presetId: string | null
  presetKnown: boolean
  presetTools: readonly string[]
  universe: ReadonlySet<string> | null
  view: WorkspaceView | null
  pool: PoolSnapshot
  cfg: Config
  override: SessionToolsetOverrideView
  baseActive: boolean
}

export interface SessionToolsetSolution {
  inherited: SessionToolsetInherited
  effective: SessionToolsetEffective
  tools: SessionToolItem[]
  inheritedCount: number
  effectiveCount: number
  conflictCount: number
}

function isAvailableTool(pool: PoolSnapshot, name: string): boolean {
  const rec = pool.byName.get(name)
  if (!rec || !rec.registered) return false
  return rec.availability === null || rec.availability.available
}

/** 计算继承默认最小工具集（不应用会话覆盖；应用预设可见域与可用性）。 */
export function solveInheritedToolset(input: {
  presetKnown: boolean
  presetTools: readonly string[]
  universe: ReadonlySet<string> | null
  view: WorkspaceView | null
  pool: PoolSnapshot
  cfg: Config
  baseActive: boolean
  presetId: string | null
}): SessionToolsetInherited {
  const internal = new Set(input.pool.internalNames)
  const effectiveUniverse =
    input.universe ??
    (input.presetKnown && input.presetTools.length > 0
      ? new Set<string>([...input.presetTools, ...internal])
      : null)
  const base = resolveBase(input.pool, input.cfg, {
    universe: effectiveUniverse,
    presetTools: input.presetTools,
  })
  const pinned = input.view && input.view.mode === 'custom' ? [...input.view.pinnedEff] : []
  return {
    presetId: input.presetId,
    presetKnown: input.presetKnown,
    presetToolCount: input.presetTools.length,
    baseTools: base.baseSet,
    workspacePinned: pinned,
    suspended: base.suspended.slice().sort(cmpStr),
    baseActive: input.baseActive,
    workspaceMode: input.view?.mode ?? 'inherit',
  }
}

/**
 * 合成生效最小工具集与逐工具清单。
 * 输入继承默认（已由 solveInheritedToolset 计算）与会话覆盖视图。
 */
export function solveSessionToolset(
  input: SessionToolsetSolveInput & { inherited: SessionToolsetInherited },
): SessionToolsetSolution {
  const { pool, view, inherited, override } = input
  const internal = new Set(pool.internalNames)
  const inheritedSet = new Set(inherited.baseTools)
  const pinnedSet = new Set(inherited.workspacePinned)
  const presetSet = new Set(input.presetTools)
  const conflicts: SessionToolsetConflict[] = []
  const pushConflict = (tool: string, code: SessionToolsetConflictCode): void => {
    if (conflicts.length >= SESSION_TOOL_DETAIL_MAX) return
    conflicts.push({ tool, code })
  }
  const denied = view?.denied ?? new Set<string>()
  const custom = view?.mode === 'custom'
  const allowed = custom && view ? view.allowed : null
  const universe = input.universe
  const inPresetUniverse = (name: string): boolean => {
    if (internal.has(name)) return true
    if (universe !== null) return universe.has(name)
    // 未见会话且预设未知：没有预设域可校验时禁止额外添加（冲突显式反馈）。
    if (input.presetKnown) return presetSet.has(name)
    return false
  }

  const effectiveRemoved = new Set<string>()
  const effectiveAdded = new Set<string>()
  const conflictByTool = new Map<string, SessionToolsetConflictCode>()
  const addConflict = (tool: string, code: SessionToolsetConflictCode): void => {
    pushConflict(tool, code)
    if (!conflictByTool.has(tool)) conflictByTool.set(tool, code)
  }

  const customActive = override.mode === 'custom'
  const removedInput = customActive ? override.removed : []
  const addedInput = customActive ? override.added : []
  for (const tool of removedInput) {
    if (typeof tool !== 'string' || tool.length === 0) continue
    if (internal.has(tool)) {
      addConflict(tool, 'SESSION_REMOVE_INTERNAL')
      continue
    }
    if (!inheritedSet.has(tool) && !pinnedSet.has(tool)) {
      addConflict(tool, 'SESSION_REMOVE_NOT_DEFAULT')
      continue
    }
    effectiveRemoved.add(tool)
  }
  for (const tool of addedInput) {
    if (typeof tool !== 'string' || tool.length === 0) continue
    if (internal.has(tool) || effectiveAdded.has(tool)) continue
    const rec = pool.byName.get(tool)
    if (!rec) {
      addConflict(tool, 'SESSION_OVERRIDE_UNKNOWN_TOOL')
      continue
    }
    if (!inPresetUniverse(tool)) {
      addConflict(tool, 'SESSION_ADD_NOT_IN_PRESET')
      continue
    }
    if (denied.has(tool)) {
      addConflict(tool, 'SESSION_ADD_WORKSPACE_DENIED')
      continue
    }
    if (allowed !== null && !allowed.has(tool)) {
      addConflict(tool, 'SESSION_ADD_WORKSPACE_SCOPE')
      continue
    }
    if (!isAvailableTool(pool, tool)) {
      addConflict(tool, 'SESSION_ADD_UNAVAILABLE')
      continue
    }
    if (inheritedSet.has(tool)) continue
    // v1.44：与运行时 decideStep [2]/[3] 对齐——deny 策略下未纳管工具不会进入最小集，也不可额外添加。
    if (input.cfg.unmanagedPolicy === 'deny' && rec.manifestStatus !== 'managed') {
      addConflict(tool, 'SESSION_ADD_UNMANAGED')
      continue
    }
    effectiveAdded.add(tool)
  }

  // 继承候选：基础集去掉被会话覆盖移除项，再并上额外项。
  const baseCandidates = new Set<string>()
  for (const n of inherited.baseTools) {
    if (internal.has(n) || !effectiveRemoved.has(n)) baseCandidates.add(n)
  }
  for (const n of effectiveAdded) baseCandidates.add(n)
  const pinnedCandidates = new Set<string>()
  for (const n of pinnedSet) {
    if (!internal.has(n) && !effectiveRemoved.has(n)) pinnedCandidates.add(n)
  }

  // 生效（模型可见候选）：内部入口恒保留；其余须可用且在工作空间允许范围内。
  const effectiveBaseSet = new Set<string>()
  const effectivePinnedSet = new Set<string>()
  const blockedByPolicy = new Map<string, string>()
  for (const n of baseCandidates) {
    if (!internal.has(n)) {
      if (denied.has(n)) {
        blockedByPolicy.set(n, 'WORKSPACE_DENIED')
        continue
      }
      if (allowed !== null && !allowed.has(n)) {
        blockedByPolicy.set(n, 'WORKSPACE_OUT_OF_SCOPE')
        continue
      }
      const rec = pool.byName.get(n)
      if (
        input.cfg.unmanagedPolicy === 'deny' &&
        rec !== undefined &&
        rec.manifestStatus !== 'managed'
      ) {
        blockedByPolicy.set(n, 'UNMANAGED_DENIED')
        continue
      }
      if (!isAvailableTool(pool, n)) continue
    }
    effectiveBaseSet.add(n)
  }
  for (const n of pinnedCandidates) {
    if (denied.has(n)) {
      blockedByPolicy.set(n, 'WORKSPACE_DENIED')
      continue
    }
    if (allowed !== null && !allowed.has(n)) {
      blockedByPolicy.set(n, 'WORKSPACE_OUT_OF_SCOPE')
      continue
    }
    const rec = pool.byName.get(n)
    if (
      input.cfg.unmanagedPolicy === 'deny' &&
      rec !== undefined &&
      rec.manifestStatus !== 'managed'
    ) {
      blockedByPolicy.set(n, 'UNMANAGED_DENIED')
      continue
    }
    if (!isAvailableTool(pool, n)) continue
    effectivePinnedSet.add(n)
  }
  const pendingToolset = [
    ...new Set([
      ...inherited.baseTools,
      ...inherited.workspacePinned,
      ...inherited.suspended,
      ...input.presetTools,
      ...(input.universe ? [...input.universe] : []),
      ...(input.presetKnown ? [...presetSet] : []),
      ...effectiveAdded,
      ...effectiveRemoved,
      ...removedInput,
      ...addedInput,
      ...conflicts.map((c) => c.tool),
      ...blockedByPolicy.keys(),
    ]),
  ]
    .filter((n) => typeof n === 'string' && n.length > 0 && pool.byName.has(n))
    .sort(cmpStr)
    .slice(0, SESSION_TOOL_DETAIL_MAX)

  const tools: SessionToolItem[] = pendingToolset.map((name) => {
    const rec = pool.byName.get(name)!
    const internalTool = internal.has(name)
    const available = isAvailableTool(pool, name)
    const included = effectiveBaseSet.has(name) || effectivePinnedSet.has(name)
    const inSessionUniverse =
      internalTool ||
      (universe !== null ? universe.has(name) : input.presetKnown ? presetSet.has(name) : false)
    let state: SessionToolState
    let reasonCode: string | undefined
    const conflictCode = conflictByTool.get(name)
    if (included) state = 'included'
    else if (conflictCode) {
      state = conflictCode === 'SESSION_ADD_UNAVAILABLE' ? 'unavailable' : 'blocked'
      reasonCode = conflictCode
    } else if (blockedByPolicy.has(name)) {
      state = 'blocked'
      reasonCode = blockedByPolicy.get(name)
    } else if (effectiveRemoved.has(name)) {
      state = 'excluded'
      reasonCode = 'OVERRIDE_REMOVED'
    } else if (inherited.suspended.includes(name) || !available) {
      state = 'suspended'
      reasonCode = 'UNAVAILABLE'
    } else {
      state = 'excluded'
    }
    let origin: SessionToolOrigin
    if (internalTool) origin = 'internal'
    else if (effectiveAdded.has(name)) origin = 'added'
    else if (effectiveRemoved.has(name)) origin = 'removed'
    else if (effectivePinnedSet.has(name) || pinnedCandidates.has(name)) origin = 'workspace'
    else if (presetSet.has(name)) origin = 'preset'
    else if (inheritedSet.has(name)) origin = 'base'
    else origin = 'none'
    return {
      name,
      pluginId: typeof rec.pluginId === 'string' && rec.pluginId.length > 0 ? rec.pluginId : null,
      tokens: rec.tokens,
      available,
      internal: internalTool,
      inPreset: presetSet.has(name),
      inInheritedBase: inheritedSet.has(name),
      inSessionUniverse,
      included,
      origin,
      state,
      ...(reasonCode ? { reasonCode } : {}),
    }
  })

  const baseOrdered = [
    ...inherited.baseTools.filter((n) => effectiveBaseSet.has(n)),
    ...effectiveAdded,
  ].filter((n, i, arr) => effectiveBaseSet.has(n) && arr.indexOf(n) === i)
  const effectiveBaseTools = baseOrdered
  const pinnedTools = inherited.workspacePinned.filter((n) => effectivePinnedSet.has(n))
  const effectiveBaseVisible = effectiveBaseTools.filter((n) => !internal.has(n))

  return {
    inherited,
    effective: {
      baseTools: effectiveBaseTools,
      pinnedTools,
      addedTools: [...effectiveAdded].sort(cmpStr),
      removedTools: [...effectiveRemoved].sort(cmpStr),
      conflicts,
    },
    tools,
    inheritedCount: inherited.baseTools.filter((n) => !internal.has(n)).length,
    effectiveCount: effectiveBaseVisible.length,
    conflictCount: conflicts.length,
  }
}
