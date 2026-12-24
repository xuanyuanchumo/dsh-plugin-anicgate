/**
 * v1.18：从 DSH 宿主运行时只读推导第三方/新内置工具 → 插件包归属。
 * v1.19：移除内置静态工具归属表，改为「宿主显式 pluginId + 宿主插件清单 + 运行时证据」。
 *
 * 背景（DSH 0.3.0-rc.4 实证）：
 * - `ToolDefinition` 没有 pluginId；官方 `tool-catalog.md` 只覆盖内置工具。
 * - Cordis Loader 的每个 entry 持有 `moduleNamespace` 与根 fiber；插件通过 `ctx.inject()` /
 *   `ctx.plugin()` 创建的派生 fiber 会被 registry 记录并继承 `fiber.entry`。
 * - 遍历 `ctx.registry.values()` 中所有带 entry 的 fiber，可收集该插件的回调源码、
 *   exported 函数源码与 Cordis effect 诊断标签（`fiber.getEffects()`）；它们均为只读数据。
 * - 归属优先级：宿主显式 `def.pluginId` → 运行时动态推导（标签/源码/注册式命名/描述片段）
 *   → 宿主已安装插件包名 token 唯一匹配；多候选冲突时返回未归属，绝不猜测。
 *
 * 动态推导按精确度依次进行（全部失败则返回未归属，绝不猜测到多个候选之一）：
 * 1. effect 标签尾部精确工具名（如 `tool-agent-team.team_task_create`）；
 * 2. 源码中的工具定义字面量（`name: 'tool'` / `toolName: 'tool'`，覆盖简单工具名）；
 * 2b. 源码中的注册式命名标识符（`applyReadTool` / `registerWaitAgent` / `createRunCodeTransport`）；
 * 2c. 多词工具名的源码精确标识符（仅取真正注册过工具的运行时插件，避免服务包描述噪声）；
 * 3. 源码含描述文本的独特片段；
 * 4. 包名 token 与工具名前缀/token 高分匹配（含宿主插件清单中的 catalogOnly 候选；
 *    同分时优先实际注册过工具的运行时候选，如 dsh-tool-schedule 胜过 dsh-schedule 服务包）；
 * 5. 仅剩唯一候选且其剩余注册槽位恰好等于剩余未归属工具数。
 *
 * 所有输入都来自可选宿主服务；任何字段缺失、访问抛错、超大源码都安全降级。
 */

import {
  containsIdentifier,
  hasBacktickQuotedReference,
  hasRegistrationStyleMatch,
  hasToolDefinitionLiteral,
  hasToolLabelEvidence,
  isDistinctiveToolName,
  prefixScore,
} from './owner-evidence.js'
export {
  containsIdentifier,
  hasRegistrationStyleMatch,
  hasToolDefinitionLiteral,
  hasToolLabelEvidence,
} from './owner-evidence.js'

import type {
  CatalogOwnerHint,
  HostFiberLike,
  HostLoaderEntryLike,
  HostLoaderLike,
  HostOwnershipSources,
  HostRegistryLike,
  PluginOwnerCandidate,
  ToolOwnershipInput,
} from './owner-types.js'
export type {
  CatalogOwnerHint,
  HostEffectLike,
  HostFiberLike,
  HostLoaderEntryLike,
  HostLoaderLike,
  HostOwnershipSources,
  HostRegistryLike,
  PluginOwnerCandidate,
  ToolOwnershipInput,
} from './owner-types.js'
import {
  MAX_CANDIDATES,
  MAX_CANDIDATES_TOTAL,
  entryIdentity,
  mergeFiber,
  type MutableCandidate,
} from './owner-collect.js'
export { normalizePluginId, stripComments } from './owner-collect.js'

/**
 * 从 loader entries 与 registry fibers 构建候选插件列表（纯同步只读，全部容错）。
 * 根 entry fiber 与同 entry 的派生 fiber 合并到同一候选；同包多条 entry 也合并。
 */
export function buildPluginOwnerCandidates(
  entriesInput: Iterable<HostLoaderEntryLike> | null | undefined,
  registryValues?: Iterable<{ fibers?: Iterable<HostFiberLike> }> | null,
): PluginOwnerCandidate[] {
  const byPlugin = new Map<string, MutableCandidate>()
  const byEntry = new Map<HostLoaderEntryLike, MutableCandidate>()
  const byEntryKey = new Map<string, MutableCandidate>()
  const ensure = (pluginId: string, entryId: string): MutableCandidate | null => {
    let c = byPlugin.get(pluginId)
    if (!c) {
      if (byPlugin.size >= MAX_CANDIDATES) return null
      c = {
        pluginId,
        entryId,
        registerCount: 0,
        labels: [],
        corpus: '',
        seenFibers: new Set(),
        seenUids: new Set(),
        seenNamespaces: new Set(),
      }
      byPlugin.set(pluginId, c)
    }
    return c
  }
  if (entriesInput) {
    try {
      for (const entry of entriesInput) {
        if (!entry || typeof entry !== 'object') continue
        const identity = entryIdentity(entry)
        if (!identity) continue
        const c = ensure(identity.pluginId, identity.entryId)
        if (!c) continue
        byEntry.set(entry, c)
        byEntryKey.set(`${identity.moduleName}|${identity.entryId}`, c)
        byEntryKey.set(identity.pluginId, c)
        mergeFiber(c, entry.fiber, entry)
      }
    } catch {
      // entries() 迭代器异常时使用已收集部分
    }
  }
  if (registryValues) {
    try {
      for (const runtime of registryValues) {
        const fibers = runtime && typeof runtime === 'object' ? runtime.fibers : undefined
        if (!fibers) continue
        for (const fiber of fibers) {
          if (!fiber || typeof fiber !== 'object') continue
          const entry = fiber.entry
          if (!entry || typeof entry !== 'object') continue
          let c: MutableCandidate | null | undefined = byEntry.get(entry)
          if (!c) {
            const identity = entryIdentity(entry)
            if (!identity) continue
            c =
              byEntryKey.get(`${identity.moduleName}|${identity.entryId}`) ??
              byEntryKey.get(identity.pluginId) ??
              ensure(identity.pluginId, identity.entryId)
            if (!c) continue
            byEntry.set(entry, c)
          }
          mergeFiber(c, fiber, entry)
        }
      }
    } catch {
      // registry.values() 结构变化时降级为仅 loader 根 fiber
    }
  }
  return [...byPlugin.values()].map((c) => ({
    pluginId: c.pluginId,
    entryId: c.entryId,
    registerCount: c.registerCount,
    labels: c.labels,
    corpus: c.corpus,
  }))
}

/** 读取宿主可选 loader/registry 服务；优先 `ctx.get(..., false)`，避免可选属性直接访问抛错。 */
export function resolveHostOwnershipSources(host: {
  get?: (name: string, strict?: boolean) => unknown
  loader?: unknown
  registry?: unknown
}): HostOwnershipSources {
  const pick = <T extends object>(
    name: 'loader' | 'registry',
    check: (v: unknown) => boolean,
  ): T | null => {
    try {
      if (typeof host.get === 'function') {
        const viaGet = host.get(name, false)
        if (check(viaGet)) return viaGet as T
      }
    } catch {
      // 继续尝试直接属性
    }
    try {
      const direct = host[name]
      if (check(direct)) return direct as T
    } catch {
      // 可选服务不可访问
    }
    return null
  }
  return {
    loader: pick<HostLoaderLike>(
      'loader',
      (v) => !!v && typeof (v as HostLoaderLike).entries === 'function',
    ),
    registry: pick<HostRegistryLike>(
      'registry',
      (v) => !!v && typeof (v as HostRegistryLike).values === 'function',
    ),
  }
}

function isStrongEvidence(candidate: PluginOwnerCandidate): boolean {
  return candidate.registerCount > 0 || candidate.labels.length > 0 || candidate.corpus.length > 0
}

function catalogHintEligible(hint: CatalogOwnerHint): boolean {
  if (!hint || typeof hint.pluginId !== 'string' || hint.pluginId.length === 0) return false
  const phase = typeof hint.phase === 'string' ? hint.phase : null
  if (phase === 'active') return true
  if (phase === null) return hint.enabled !== false
  return false
}

/**
 * v1.19：把宿主插件清单（无运行时 fiber 证据的包）合并进候选；已有运行时候选优先。
 * 仅纳入当前启用或 active 的插件，避免禁用/失败插件抢占前缀匹配。
 */
export function mergeCatalogOwnerCandidates(
  runtimeCandidates: readonly PluginOwnerCandidate[],
  hints: readonly CatalogOwnerHint[] | null | undefined,
): PluginOwnerCandidate[] {
  const out: PluginOwnerCandidate[] = [...runtimeCandidates]
  if (!hints || hints.length === 0) return out
  const seen = new Set(runtimeCandidates.map((c) => c.pluginId))
  for (const hint of hints) {
    if (out.length >= MAX_CANDIDATES_TOTAL) break
    if (!catalogHintEligible(hint)) continue
    if (seen.has(hint.pluginId)) continue
    seen.add(hint.pluginId)
    out.push({
      pluginId: hint.pluginId,
      entryId: hint.pluginId,
      registerCount: 0,
      labels: [],
      corpus: '',
      catalogOnly: true,
    })
  }
  return out
}

function normalizeDescription(description: string): string {
  return description.replace(/\s+/g, ' ').trim()
}

/**
 * 纯函数：为未归属工具推导插件 ID（返回 name → pluginId）。
 * 只处理没有显式 pluginId 的工具；多候选无法唯一判定时留空。
 */
export function attributeToolOwners(
  tools: readonly ToolOwnershipInput[],
  candidatesInput: readonly PluginOwnerCandidate[],
): Map<string, string> {
  const result = new Map<string, string>()
  const pending = tools.filter(
    (t) =>
      typeof t.name === 'string' &&
      t.name.length > 0 &&
      !(t.nameInCatalog === true) &&
      !(typeof t.explicitPluginId === 'string' && t.explicitPluginId.trim().length > 0),
  )
  if (pending.length === 0 || candidatesInput.length === 0) return result
  // 同一 pluginId 只保留一个候选：运行时候选优先于 catalogOnly。
  const dedup = new Map<string, PluginOwnerCandidate>()
  for (const c of candidatesInput) {
    if (!c || typeof c.pluginId !== 'string' || c.pluginId.length === 0) continue
    const prev = dedup.get(c.pluginId)
    if (!prev || (prev.catalogOnly === true && c.catalogOnly !== true)) dedup.set(c.pluginId, c)
  }
  const candidates = [...dedup.values()]
  if (candidates.length === 0) return result

  const runtimeCandidates = candidates.filter((c) => c.catalogOnly !== true)
  const evidenceRaw = runtimeCandidates.filter(isStrongEvidence)
  const sourceCandidates = evidenceRaw.length > 0 ? evidenceRaw : runtimeCandidates
  const assigned = new Map<string, string>()
  const assignedCount = new Map<string, number>()
  const assign = (toolName: string, pluginId: string): void => {
    if (assigned.has(toolName)) return
    assigned.set(toolName, pluginId)
    assignedCount.set(pluginId, (assignedCount.get(pluginId) ?? 0) + 1)
  }
  const remaining = (): ToolOwnershipInput[] => pending.filter((t) => !assigned.has(t.name))

  const assignByEvidence = (toolName: string, hits: readonly PluginOwnerCandidate[]): void => {
    if (hits.length === 0) return
    if (hits.length === 1) {
      assign(toolName, (hits[0] as PluginOwnerCandidate).pluginId)
      return
    }
    const scored = hits
      .map((c) => ({
        c,
        score: prefixScore(c.pluginId, toolName),
        reg: c.registerCount,
      }))
      .sort((a, b) => b.score - a.score || b.reg - a.reg)
    const best = scored[0]
    if (!best) return
    const second = scored[1]
    if (!second) {
      assign(toolName, best.c.pluginId)
      return
    }
    if (best.score > second.score) {
      assign(toolName, best.c.pluginId)
      return
    }
    // 同分时只允许“真实注册过工具的运行时插件”压过纯服务包（reg=0）；
    // 必须以非零包名前缀分为前提，避免两个插件源码同含一个普通工具名时被注册数误判。
    if (best.score === second.score && best.score > 0 && best.reg > second.reg && best.reg > 0) {
      assign(toolName, best.c.pluginId)
    }
  }

  const hasStrongToolPackageConflict = (
    candidate: PluginOwnerCandidate,
    toolName: string,
  ): boolean => {
    const ownScore = prefixScore(candidate.pluginId, toolName)
    for (const other of candidates) {
      if (other.pluginId === candidate.pluginId) continue
      const otherScore = prefixScore(other.pluginId, toolName)
      if (otherScore >= 26 && otherScore > ownScore + 1) return true
    }
    return false
  }

  // 1. effect 标签尾部精确匹配（如 tool-agent-team.team_task_create）
  for (const tool of remaining()) {
    const hits = sourceCandidates.filter((c) =>
      c.labels.some((label) => hasToolLabelEvidence(label, tool.name)),
    )
    assignByEvidence(tool.name, hits)
  }

  // 2. 源码中的工具定义字面量（name: 'tool' / const TOOL_NAME = 'tool'）：覆盖单词工具名。
  // 仅信任实际注册过工具的运行时插件（reg>0），避免 API/服务包里的同名对象属性抢归属。
  for (const tool of remaining()) {
    const hits = sourceCandidates.filter(
      (c) => c.registerCount > 0 && hasToolDefinitionLiteral(c.corpus, tool.name),
    )
    assignByEvidence(tool.name, hits)
  }

  // 2b. 注册式命名标识符（applyReadTool / registerWaitAgent / createRunCodeTransport）
  // 先于泛源码匹配：注册式命名比“描述字符串里出现工具名”更具体。
  for (const tool of remaining()) {
    const hits = sourceCandidates.filter((c) => hasRegistrationStyleMatch(c.corpus, tool.name))
    assignByEvidence(tool.name, hits)
  }

  // 2c. 多词工具名的源码精确标识符：仅取真正注册过工具的插件，排除服务包描述字符串噪声。
  // 若唯一命中来自无关插件源码文本，而宿主清单里的“显式 tool 包”给出完整工具名前缀，则让位给强工具包。
  for (const tool of remaining()) {
    if (!isDistinctiveToolName(tool.name)) continue
    const registrantHits = sourceCandidates.filter(
      (c) => c.registerCount > 0 && containsIdentifier(c.corpus, tool.name),
    )
    if (
      registrantHits.length === 1 &&
      !hasBacktickQuotedReference((registrantHits[0] as PluginOwnerCandidate).corpus, tool.name) &&
      hasStrongToolPackageConflict(registrantHits[0] as PluginOwnerCandidate, tool.name)
    ) {
      continue
    }
    assignByEvidence(tool.name, registrantHits)
  }

  // 3. 描述文本独特片段匹配（名称由常量/配置拼接时仍可能命中内联描述）
  for (const tool of remaining()) {
    const desc = normalizeDescription(tool.description ?? '')
    if (desc.length < 16) continue
    const snippets = [desc.slice(0, 48), desc.slice(0, 32)].filter((s) => s.length >= 16)
    const hits = sourceCandidates.filter((c) =>
      snippets.some((s) => c.corpus.includes(s) || c.labels.some((l) => l.includes(s))),
    )
    assignByEvidence(tool.name, hits)
  }

  // 4. 包名 token / 工具名前缀唯一高分匹配（含宿主插件清单中的 catalogOnly 候选）
  for (const tool of remaining()) {
    const scored = candidates
      .map((c) => ({ c, score: prefixScore(c.pluginId, tool.name), reg: c.registerCount }))
      .filter((x) => x.score >= 3)
      .sort((a, b) => b.score - a.score || b.reg - a.reg)
    if (scored.length === 0) continue
    const best = scored[0] as { c: PluginOwnerCandidate; score: number; reg: number }
    const second = scored[1]
    if (!second || best.score >= second.score + 2) {
      assign(tool.name, best.c.pluginId)
      continue
    }
    if (best.score === second.score && best.reg > second.reg && best.reg > 0) {
      assign(tool.name, best.c.pluginId)
    }
  }

  // 5. 唯一剩余候选的注册槽位恰好覆盖全部剩余工具
  const left = remaining()
  if (left.length > 0) {
    const capacities = sourceCandidates
      .filter((c) => c.registerCount > 0)
      .map((c) => ({
        c,
        cap: c.registerCount - (assignedCount.get(c.pluginId) ?? 0),
      }))
      // 仅考虑已通过标签/源码/前缀命中至少一个工具的候选，避免未参与证据匹配的插件干扰唯一性。
      .filter((x) => x.cap > 0 && (assignedCount.get(x.c.pluginId) ?? 0) > 0)
    if (capacities.length === 1 && (capacities[0] as { cap: number }).cap === left.length) {
      const only = capacities[0] as { c: PluginOwnerCandidate }
      for (const tool of left) assign(tool.name, only.c.pluginId)
    }
  }

  for (const [name, pluginId] of assigned) result.set(name, pluginId)
  return result
}

/** 从宿主收集动态归属表；服务缺失/异常返回空 Map。catalogHints 为 v1.19 宿主插件目录提示。 */
export function resolveHostToolOwners(
  tools: readonly ToolOwnershipInput[],
  sources: HostOwnershipSources | null | undefined,
  catalogHints?: readonly CatalogOwnerHint[] | null,
): Map<string, string> {
  const hasSources = !!sources && (!!sources.loader || !!sources.registry)
  const hasHints = Array.isArray(catalogHints) && catalogHints.length > 0
  if (!hasSources && !hasHints) return new Map()
  let entries: Iterable<HostLoaderEntryLike> | null = null
  try {
    entries =
      sources && sources.loader && typeof sources.loader.entries === 'function'
        ? sources.loader.entries()
        : null
  } catch {
    entries = null
  }
  let registryValues: Iterable<{ fibers?: Iterable<HostFiberLike> }> | null = null
  try {
    registryValues =
      sources && sources.registry && typeof sources.registry.values === 'function'
        ? sources.registry.values()
        : null
  } catch {
    registryValues = null
  }
  const runtimeCandidates = buildPluginOwnerCandidates(entries, registryValues)
  const candidates = mergeCatalogOwnerCandidates(runtimeCandidates, catalogHints)
  if (candidates.length === 0) return new Map()
  return attributeToolOwners(tools, candidates)
}
