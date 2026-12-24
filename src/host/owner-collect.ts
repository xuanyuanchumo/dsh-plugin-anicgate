/**
 * v1.33：宿主插件归属采集纯工具域（从 host/plugin-owners.ts 拆分）。
 * 承载插件 ID 归一化、注释剥离、fiber 标签/源码/导出命名空间收集、候选聚合与上限控制；
 * 全程只读宿主对象，任意字段缺失/抛错/超大输入安全降级。
 */
import type { HostEffectLike, HostFiberLike, HostLoaderEntryLike } from './owner-types.js'

/** 单个候选源码语料上限；多个 fiber 合并时超限后不再追加，避免大数据插件拖慢采集。 */
const MAX_CORPUS_PER_CANDIDATE = 600_000
const MAX_LABELS_PER_CANDIDATE = 600
const MAX_LABEL_CHARS = 160
export const MAX_CANDIDATES = 400
export const MAX_CANDIDATES_TOTAL = 600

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
    return stripComments(Function.prototype.toString.call(value))
  } catch {
    return ''
  }
}

/**
 * 轻量剥离 JS 行/块注释（保留字符串与模板字面量），避免注释里提到的外部工具名被误判为归属证据。
 * 线性扫描、容错：不是完整解析器，异常输入只影响自身语料。
 */
export function stripComments(source: string): string {
  if (!source) return ''
  const n = source.length
  let out = ''
  let i = 0
  while (i < n) {
    const ch = source[i] as string
    const next = i + 1 < n ? source[i + 1] : ''
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch
      out += ch
      i += 1
      while (i < n) {
        const c = source[i] as string
        out += c
        i += 1
        if (c === '\\') {
          if (i < n) {
            out += source[i] as string
            i += 1
          }
          continue
        }
        if (c === quote) break
      }
      continue
    }
    if (ch === '/' && next === '/') {
      i += 2
      while (i < n) {
        const c = source[i] as string
        if (c === '\n' || c === '\r') break
        i += 1
      }
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i = Math.min(n, i + 2)
      out += ' '
      continue
    }
    out += ch
    i += 1
  }
  return out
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

export interface MutableCandidate {
  pluginId: string
  entryId: string
  registerCount: number
  labels: string[]
  corpus: string
  seenFibers: Set<unknown>
  seenUids: Set<number>
  seenNamespaces: Set<unknown>
}

export function entryIdentity(
  entry: HostLoaderEntryLike,
): { entryId: string; moduleName: string; pluginId: string } | null {
  const options = entry && typeof entry === 'object' ? entry.options : undefined
  const moduleName = options && typeof options.name === 'string' ? options.name.trim() : ''
  const entryId = options && typeof options.id === 'string' ? options.id.trim() : ''
  const pluginId = normalizePluginId(moduleName)
  if (!pluginId) return null
  return { entryId: entryId || pluginId, moduleName, pluginId }
}

export function mergeFiber(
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
