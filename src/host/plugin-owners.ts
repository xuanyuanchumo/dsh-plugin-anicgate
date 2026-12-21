/**
 * v1.18：从 DSH 宿主运行时只读推导第三方/新内置工具 → 插件包归属。
 *
 * 背景（DSH 0.3.0-rc.4 实证）：
 * - `ToolDefinition` 没有 pluginId；官方 `tool-catalog.md` 只覆盖内置工具。
 * - Cordis Loader 的每个 entry 持有 `moduleNamespace` 与根 fiber；插件通过 `ctx.inject()` /
 *   `ctx.plugin()` 创建的派生 fiber 会被 registry 记录并继承 `fiber.entry`。
 * - 遍历 `ctx.registry.values()` 中所有带 entry 的 fiber，可收集该插件的回调源码、
 *   exported 函数源码与 Cordis effect 诊断标签（`fiber.getEffects()`）；它们均为只读数据。
 * - 归属优先级：宿主显式 `def.pluginId` → 官方静态目录 → 运行时动态推导 → 命名前缀兜底。
 *
 * 动态推导按精确度依次进行（全部失败则返回未归属，绝不猜测到多个候选之一）：
 * 1. effect 标签含精确工具名（如 `dsh-plugin-dev-kb: register dsh_kb_search`）；
 * 2. 插件回调/导出函数源码含精确工具名标识符（含子 fiber 与 moduleNamespace 导出）；
 * 3. 源码含描述文本的独特片段；
 * 4. 包名 token 与工具名前缀/token 唯一高分匹配（如 vault_* → dsh-token-vault）；
 * 5. 仅剩唯一候选且其剩余注册槽位恰好等于剩余未归属工具数。
 *
 * 所有输入都来自可选宿主服务；任何字段缺失、访问抛错、超大源码都安全降级。
 */

export interface HostEffectLike {
  label?: unknown
  children?: readonly HostEffectLike[]
}

export interface HostFiberLike {
  uid?: number | null
  runtime?: { callback?: unknown } | null
  entry?: HostLoaderEntryLike | null
  getEffects?: () => readonly HostEffectLike[]
}

export interface HostLoaderEntryLike {
  options?: { id?: unknown; name?: unknown } | null
  fiber?: HostFiberLike | null
  moduleNamespace?: unknown
}

export interface HostLoaderLike {
  entries?: () => Iterable<HostLoaderEntryLike>
}

export interface HostRegistryLike {
  values?: () => Iterable<{ fibers?: Iterable<HostFiberLike> }>
}

export interface HostOwnershipSources {
  loader?: HostLoaderLike | null
  registry?: HostRegistryLike | null
}

export interface PluginOwnerCandidate {
  /** 归一化插件 ID：官方包去 `@deepseek-ai/` 前缀；第三方保留 scope。 */
  pluginId: string
  entryId: string
  /** 该插件收集到的 `tools.register()` effect 数（可能跨子 fiber）。 */
  registerCount: number
  /** Cordis effect 诊断标签（截断、限量）。 */
  labels: readonly string[]
  /** 合并后的函数源码语料（截断）。 */
  corpus: string
}

export interface ToolOwnershipInput {
  name: string
  description?: string
  explicitPluginId?: string | null
  nameInCatalog?: boolean
}

/** 单个候选源码语料上限；多个 fiber 合并时超限后不再追加，避免大数据插件拖慢采集。 */
const MAX_CORPUS_PER_CANDIDATE = 600_000
const MAX_LABELS_PER_CANDIDATE = 600
const MAX_LABEL_CHARS = 160
const MAX_CANDIDATES = 400

const PACKAGE_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)*$/i

/** 把 loader entry 的模块名归一成稳定的插件 ID；非包名（cordis:* / 路径）返回空串。 */
export function normalizePluginId(moduleName: unknown): string {
  if (typeof moduleName !== 'string') return ''
  const raw = moduleName.trim()
  if (!raw || raw.includes(':') || !PACKAGE_NAME_RE.test(raw)) return ''
  if (raw.startsWith('@')) {
    const parts = raw.split('/')
    if (parts.length < 2) return ''
    const scope = parts[0] as string
    const pkg = parts[1] as string
    return scope === '@deepseek-ai' ? pkg : `${scope}/${pkg}`
  }
  return raw.split('/')[0] as string
}

function safeString(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.length > max ? value.slice(0, max) : value
}

function functionSource(value: unknown): string {
  if (typeof value !== 'function') return ''
  try {
    return Function.prototype.toString.call(value)
  } catch {
    return ''
  }
}

function flattenLabels(
  nodes: readonly HostEffectLike[] | undefined,
  out: string[],
  seen: Set<object>,
): void {
  if (!Array.isArray(nodes)) return
  for (const node of nodes) {
    if (!node || typeof node !== 'object' || seen.has(node)) continue
    seen.add(node)
    if (typeof node.label === 'string' && node.label.length > 0 && out.length < 1200) {
      out.push(safeString(node.label, MAX_LABEL_CHARS))
    }
    if (Array.isArray(node.children)) flattenLabels(node.children, out, seen)
  }
}

function readFiberEffects(fiber: HostFiberLike): string[] {
  if (typeof fiber.getEffects !== 'function') return []
  try {
    const nodes = fiber.getEffects()
    if (!Array.isArray(nodes)) return []
    const out: string[] = []
    flattenLabels(nodes as readonly HostEffectLike[], out, new Set())
    return out
  } catch {
    return []
  }
}

function exportedSource(ns: unknown): string {
  if (!ns || typeof ns !== 'object') return ''
  let out = ''
  try {
    for (const value of Object.values(ns as Record<string, unknown>)) {
      if (typeof value === 'function') {
        out += `\n${functionSource(value)}`
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'function') out += `\n${functionSource(item)}`
        }
      }
      if (out.length >= MAX_CORPUS_PER_CANDIDATE) break
    }
  } catch {
    // 某些模块命名空间带 getter；读取失败忽略
  }
  return out
}

interface MutableCandidate {
  pluginId: string
  entryId: string
  registerCount: number
  labels: string[]
  corpus: string
  seenFibers: Set<unknown>
  seenUids: Set<number>
  seenNamespaces: Set<unknown>
}

function entryIdentity(
  entry: HostLoaderEntryLike,
): { entryId: string; moduleName: string; pluginId: string } | null {
  const options = entry && typeof entry === 'object' ? entry.options : undefined
  const moduleName = options && typeof options.name === 'string' ? options.name.trim() : ''
  const entryId = options && typeof options.id === 'string' ? options.id.trim() : ''
  const pluginId = normalizePluginId(moduleName)
  if (!pluginId) return null
  if (entryId === 'dsh-plugin-anicgate' || pluginId === 'dsh-plugin-anicgate') return null
  return { entryId: entryId || pluginId, moduleName, pluginId }
}

function mergeFiber(
  candidate: MutableCandidate,
  fiber: HostFiberLike | null | undefined,
  entry: HostLoaderEntryLike,
): void {
  if (!fiber || typeof fiber !== 'object' || candidate.seenFibers.has(fiber)) return
  // loader entry 的根 fiber 与 registry 中的同一 fiber 可能是不同包装对象；按 uid 去重，
  // 避免同一回调/标签被重复聚合导致注册计数翻倍与语料提前触顶。
  const uid = typeof fiber.uid === 'number' && Number.isFinite(fiber.uid) ? fiber.uid : null
  if (uid !== null && candidate.seenUids.has(uid)) return
  candidate.seenFibers.add(fiber)
  if (uid !== null) candidate.seenUids.add(uid)
  // 同一 entry 的多个派生 fiber 共享 moduleNamespace；每个命名空间只聚合一次并优先收录，
  // 避免重复源码占满语料上限导致后续 fiber 的工具名无法命中。
  const ns = entry.moduleNamespace
  if (ns && typeof ns === 'object' && !candidate.seenNamespaces.has(ns)) {
    candidate.seenNamespaces.add(ns)
    const nsSrc = exportedSource(ns)
    if (nsSrc && candidate.corpus.length < MAX_CORPUS_PER_CANDIDATE) {
      const room = MAX_CORPUS_PER_CANDIDATE - candidate.corpus.length
      candidate.corpus += `\n${nsSrc.slice(0, room)}`
    }
  }
  const cbSrc = functionSource(fiber.runtime?.callback)
  if (cbSrc && candidate.corpus.length < MAX_CORPUS_PER_CANDIDATE) {
    const room = MAX_CORPUS_PER_CANDIDATE - candidate.corpus.length
    candidate.corpus += `\n${cbSrc.slice(0, room)}`
  }
  const labels = readFiberEffects(fiber)
  for (const label of labels) {
    if (label === 'tools.register()') candidate.registerCount += 1
    if (candidate.labels.length < MAX_LABELS_PER_CANDIDATE) candidate.labels.push(label)
  }
}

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

function isIdentChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  )
}

/** 在文本中查找精确标识符边界匹配（避免 `read` 命中 `thread`）。 */
export function containsIdentifier(text: string, needle: string): boolean {
  if (!text || !needle) return false
  let from = 0
  for (;;) {
    const idx = text.indexOf(needle, from)
    if (idx < 0) return false
    const before = idx > 0 ? text.charCodeAt(idx - 1) : -1
    const afterIdx = idx + needle.length
    const after = afterIdx < text.length ? text.charCodeAt(afterIdx) : -1
    if ((before < 0 || !isIdentChar(before)) && (after < 0 || !isIdentChar(after))) return true
    from = idx + 1
  }
}

function splitTokens(value: string): string[] {
  const out: string[] = []
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
  if (!spaced) return out
  for (const part of spaced.split(/\s+/)) {
    const token = part.toLowerCase()
    if (token.length > 0) out.push(token)
  }
  return out
}

/** 包名 → 判别 token（去掉 npm scope、`dsh-` 前缀与泛化词 tool/plugin）。 */
function packageTokens(pluginId: string): string[] {
  const bare = pluginId.startsWith('@') ? pluginId.split('/').slice(1).join('/') : pluginId
  const parts = bare.split('/')
  let tokens = splitTokens(parts[0] ?? '')
  if (tokens[0] === 'dsh') tokens = tokens.slice(1)
  return tokens.filter((t) => t.length >= 2 || /^[a-z0-9]$/.test(t))
}

function prefixScore(pluginId: string, toolName: string): number {
  const tokens = packageTokens(pluginId)
  if (tokens.length === 0) return 0
  const toolTokens = splitTokens(toolName)
  if (toolTokens.length === 0) return 0
  let score = 0
  const joinedUnderscore = tokens.join('_')
  const joinedDash = tokens.join('-')
  const lowerName = toolName.toLowerCase()
  if (
    lowerName === joinedUnderscore ||
    lowerName === joinedDash ||
    lowerName.startsWith(`${joinedUnderscore}_`) ||
    lowerName.startsWith(`${joinedUnderscore}-`) ||
    lowerName.startsWith(`${joinedDash}_`) ||
    lowerName.startsWith(`${joinedDash}-`)
  ) {
    score += 8
  }
  // 包 token 作为连续子序列出现在工具名 token 中
  for (let i = 0; i + tokens.length <= toolTokens.length; i += 1) {
    let ok = true
    for (let j = 0; j < tokens.length; j += 1) {
      if (toolTokens[i + j] !== tokens[j]) {
        ok = false
        break
      }
    }
    if (ok) {
      score += 6
      break
    }
  }
  // 包的首尾判别 token 直接作为工具名前缀/token（vault_* / *_vault）
  const distinctive = tokens.filter(
    (t) => !['tool', 'tools', 'plugin', 'plugins', 'hub', 'mcp'].includes(t),
  )
  const probe = distinctive.length > 0 ? distinctive : tokens
  if (probe.some((t) => toolTokens[0] === t)) score += 3
  let overlap = 0
  for (const t of probe) if (toolTokens.includes(t)) overlap += 1
  score += Math.min(overlap, 3)
  return score
}

function normalizeDescription(description: string): string {
  return description.replace(/\s+/g, ' ').trim()
}

/**
 * 纯函数：为未归属工具推导插件 ID（返回 name → pluginId）。
 * 只处理没有显式 pluginId、也不在官方静态目录中的工具。多候选无法唯一判定时留空。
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
  const candidates = candidatesInput.filter(
    (c) => typeof c.pluginId === 'string' && c.pluginId.length > 0,
  )
  if (candidates.length === 0) return result
  const withRegisters = candidates.filter((c) => c.registerCount > 0)
  const sourceCandidates = withRegisters.length > 0 ? withRegisters : candidates
  const assigned = new Map<string, string>()
  const assignedCount = new Map<string, number>()
  const assign = (toolName: string, pluginId: string): void => {
    if (assigned.has(toolName)) return
    assigned.set(toolName, pluginId)
    assignedCount.set(pluginId, (assignedCount.get(pluginId) ?? 0) + 1)
  }
  const remaining = (): ToolOwnershipInput[] => pending.filter((t) => !assigned.has(t.name))

  // 1. effect 标签精确匹配（最可信：插件作者显式写入的工具名）
  for (const tool of remaining()) {
    const hits = sourceCandidates.filter((c) =>
      c.labels.some((label) => containsIdentifier(label, tool.name)),
    )
    if (hits.length === 1) assign(tool.name, (hits[0] as PluginOwnerCandidate).pluginId)
  }

  // 2. 回调/导出函数源码精确匹配（含派生 fiber 与 moduleNamespace）
  for (const tool of remaining()) {
    const hits = sourceCandidates.filter((c) => containsIdentifier(c.corpus, tool.name))
    if (hits.length === 1) {
      assign(tool.name, (hits[0] as PluginOwnerCandidate).pluginId)
      continue
    }
    if (hits.length > 1) {
      const scored = hits
        .map((c) => ({ c, score: prefixScore(c.pluginId, tool.name) }))
        .sort((a, b) => b.score - a.score)
      if (scored[0] && scored[0].score > 0 && (!scored[1] || scored[0].score > scored[1].score))
        assign(tool.name, scored[0].c.pluginId)
    }
  }

  // 3. 描述文本独特片段匹配（名称由常量拼接时仍可能命中内联描述）
  for (const tool of remaining()) {
    const desc = normalizeDescription(tool.description ?? '')
    if (desc.length < 16) continue
    const snippets = [desc.slice(0, 48), desc.slice(0, 32)].filter((s) => s.length >= 16)
    const hits = sourceCandidates.filter((c) =>
      snippets.some((s) => c.corpus.includes(s) || c.labels.some((l) => l.includes(s))),
    )
    if (hits.length === 1) assign(tool.name, (hits[0] as PluginOwnerCandidate).pluginId)
  }

  // 4. 包名 token / 工具名前缀唯一高分匹配（vault_*、mcp_connector_* 等）
  for (const tool of remaining()) {
    const scored = sourceCandidates
      .map((c) => ({ c, score: prefixScore(c.pluginId, tool.name) }))
      .filter((x) => x.score >= 3)
      .sort((a, b) => b.score - a.score)
    if (scored.length === 0) continue
    const best = scored[0] as { c: PluginOwnerCandidate; score: number }
    const second = scored[1]
    if (!second || best.score >= second.score + 2) assign(tool.name, best.c.pluginId)
  }

  // 5. 唯一剩余候选的注册槽位恰好覆盖全部剩余工具
  const left = remaining()
  if (left.length > 0) {
    const capacities = sourceCandidates
      .map((c) => ({
        c,
        cap: c.registerCount - (assignedCount.get(c.pluginId) ?? 0),
      }))
      // 仅考虑已通过标签/源码/前缀命中至少一个工具的候选，避免官方内置插件
      // （其工具已在 nameInCatalog 中被排除）的剩余槽位干扰唯一性判断。
      .filter((x) => x.cap > 0 && (assignedCount.get(x.c.pluginId) ?? 0) > 0)
    if (capacities.length === 1 && (capacities[0] as { cap: number }).cap === left.length) {
      const only = capacities[0] as { c: PluginOwnerCandidate }
      for (const tool of left) assign(tool.name, only.c.pluginId)
    }
  }

  for (const [name, pluginId] of assigned) result.set(name, pluginId)
  return result
}

/** 从宿主收集动态归属表；服务缺失/异常返回空 Map。 */
export function resolveHostToolOwners(
  tools: readonly ToolOwnershipInput[],
  sources: HostOwnershipSources | null | undefined,
): Map<string, string> {
  if (!sources || (!sources.loader && !sources.registry)) return new Map()
  let entries: Iterable<HostLoaderEntryLike> | null = null
  try {
    entries =
      sources.loader && typeof sources.loader.entries === 'function'
        ? sources.loader.entries()
        : null
  } catch {
    entries = null
  }
  let registryValues: Iterable<{ fibers?: Iterable<HostFiberLike> }> | null = null
  try {
    registryValues =
      sources.registry && typeof sources.registry.values === 'function'
        ? sources.registry.values()
        : null
  } catch {
    registryValues = null
  }
  const candidates = buildPluginOwnerCandidates(entries, registryValues)
  return attributeToolOwners(tools, candidates)
}
