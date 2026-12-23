/**
 * v1.20：未纳管宿主工具的动态元数据推断（纯函数、无静态工具/插件清单）。
 * - 标签：宿主标签 ∪ 同义词表命中（工具名 camelCase/snake_case 词元 + 描述）；
 * - 关键词：名称词元 ∪ 配置 toolKeywords ∪ 描述中高信号词（仅未纳管工具，上限内）；
 * - 风险：仅对未纳管工具，以显式高风险英文/中文词元推断 manual-only（不误伤 write/edit/patch 等普通写工具）；
 * - 全部结果受字符集与数量上限约束，可安全用于打分与面板展示。
 */
import type { Config } from '../config.js'
import { toolNameTokens } from '../shared/tool-name.js'
import { cmpStr, dedupe } from '../util/text.js'
import { normalizeText, termHit } from '../shared/text-match.js'

const TAG_RE = /^[a-z][a-z0-9-]{0,31}$/
const WORD_RE = /^[a-z0-9_-]{2,24}$/
const CJK_WORD_RE = /^[\u3400-\u9fff]{2,8}$/

/** 自动常驻基础集的核心标签（只读/读取/文件类）；写入与执行类默认不常驻。 */
export const AUTO_BASE_TAGS: readonly string[] = Object.freeze(['read', 'file'])
export const AUTO_BASE_EXCLUDED_TAGS: readonly string[] = Object.freeze([
  'write',
  'shell',
  'destructive',
])
/** 自动常驻候选上限（独立于 maxBaseTools，避免全量搜索/文件工具挤占 token 预算）。 */
export const AUTO_BASE_MAX = 6

/** 未纳管工具描述推断时忽略的通用英文词（减少关键词噪声与误触发）。 */
const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'these',
  'those',
  'your',
  'you',
  'use',
  'used',
  'using',
  'when',
  'where',
  'which',
  'what',
  'will',
  'would',
  'should',
  'could',
  'can',
  'may',
  'might',
  'must',
  'into',
  'onto',
  'over',
  'under',
  'about',
  'after',
  'before',
  'during',
  'between',
  'within',
  'without',
  'through',
  'returns',
  'return',
  'result',
  'results',
  'value',
  'values',
  'current',
  'currently',
  'given',
  'provided',
  'specified',
  'including',
  'include',
  'includes',
  'such',
  'than',
  'then',
  'also',
  'only',
  'not',
  'all',
  'any',
  'one',
  'two',
  'more',
  'most',
  'some',
  'each',
  'other',
  'others',
  'new',
  'existing',
  'first',
  'last',
  'next',
  'tool',
  'tools',
  'call',
  'calls',
  'run',
  'runs',
  'make',
  'makes',
  'get',
  'gets',
  'set',
  'sets',
  'list',
  'lists',
  'user',
  'users',
  'file',
  'files',
  'path',
  'paths',
  'name',
  'names',
  'text',
  'string',
  'object',
  'array',
  'boolean',
  'number',
  'data',
  'information',
  'based',
  'whether',
  'while',
  'there',
  'their',
  'them',
  'they',
  'have',
  'has',
  'had',
  'been',
  'being',
  'are',
  'was',
  'were',
  'will',
  'not',
  'but',
  'if',
  'as',
  'at',
  'by',
  'on',
  'of',
  'to',
  'in',
  'or',
  'an',
  'a',
  'is',
  'it',
  'its',
  'be',
  'do',
  'does',
  'did',
  'so',
  'no',
  'yes',
  'via',
])

/** 显式高风险动作词（按整词/词元匹配，避免 remove 误伤等）。 */
const RISKY_TERMS = new Set([
  'delete',
  'deleted',
  'deleting',
  'remove',
  'removed',
  'removing',
  'destroy',
  'destroyed',
  'drop',
  'dropped',
  'wipe',
  'wiped',
  'truncate',
  'truncated',
  'uninstall',
  'uninstalled',
  'revoke',
  'revoked',
  'purge',
  'purged',
  'kill',
  'killed',
  'terminate',
  'terminated',
  'reset',
  'overwrite',
  'overwritten',
  'clear',
  'cleared',
])

function sanitizeHostTagList(hostTags: readonly string[] | undefined): string[] {
  if (!hostTags) return []
  return dedupe(hostTags.filter((t) => typeof t === 'string' && TAG_RE.test(t))).slice(0, 8)
}

/**
 * 为未纳管工具推断标签（宿主标签优先，其次按 cfg.synonyms 顺序推断，最多 8 个）。
 * 输入 name 支持 camelCase；description 可为空（此时仅凭名称词元推断）。
 */
export function deriveUnmanagedTags(
  name: string,
  description: string,
  hostTags: readonly string[] | undefined,
  cfg: Config,
): string[] {
  const base = sanitizeHostTagList(hostTags)
  const seen = new Set(base)
  const tokens = toolNameTokens(name)
  // 用空格分隔的 camelCase 词元 + 原始描述，避免 analyzeImage 被当作单个不可分 token
  const text = normalizeText(`${tokens.join(' ')} ${description}`)
  if (text.length === 0) return base
  for (const [tagRaw, words] of Object.entries(cfg.synonyms)) {
    const tag = tagRaw.toLowerCase()
    if (!TAG_RE.test(tag) || seen.has(tag) || tag === 'destructive') continue
    const terms = [tag, ...words.map((w) => normalizeText(String(w)))]
    if (terms.some((term) => term.length > 0 && termHit(text, term))) {
      seen.add(tag)
      base.push(tag)
      if (base.length >= 8) break
    }
  }
  return base
}

/**
 * 从工具描述提取高信号检索词（仅未纳管工具；去重、去停用词、去名称词元，最多 12 个）。
 * 支持英文/数字词元与 2–8 字中文短语；不生成自由文本，全部通过关键词字符集校验。
 */
export function deriveDescriptionKeywords(
  name: string,
  description: string,
  extra?: readonly string[],
): string[] {
  const nameTokens = new Set(toolNameTokens(name))
  const out: string[] = []
  const seen = new Set<string>()
  const push = (raw: string): void => {
    const w = raw.normalize('NFKC').trim().toLowerCase()
    if (!w || w.length < 2 || w.length > 24 || nameTokens.has(w) || STOPWORDS.has(w) || seen.has(w))
      return
    if (!WORD_RE.test(w) && !CJK_WORD_RE.test(w)) return
    seen.add(w)
    out.push(w)
  }
  for (const w of extra ?? []) push(w)
  // 英文/数字词元：按非字母数字切分
  for (const m of description.toLowerCase().matchAll(/[a-z0-9_-]{2,24}/g)) push(m[0])
  // 中文短语：按标点/空白切分后取 2–8 字片段（超出截断，避免整句噪声）
  for (const segment of description.match(/[\u3400-\u9fff]+/g) ?? []) {
    if (segment.length <= 8) push(segment)
    else {
      for (let i = 0; i + 2 <= segment.length && out.length < 26; i += 2) {
        push(segment.slice(i, i + 6))
      }
    }
  }
  return out.slice(0, 12)
}

/**
 * 未纳管工具是否应视为高风险（仅显式高风险动作词元/宿主 destructive 标签）。
 * 刻意只检查工具名词元而不扫描描述正文：避免 `write`/`edit` 描述中的
 * “overwrite an existing file” 被误判为仅手动解锁，普通写工具仍可按需解锁/激活。
 */
export function inferUnmanagedRisky(
  name: string,
  _description: string,
  tags: readonly string[],
): boolean {
  if (tags.includes('destructive')) return true
  const tokens = toolNameTokens(name)
  return tokens.some((t) => RISKY_TERMS.has(t))
}

export function isProgressive(cfg: Config): boolean {
  return cfg.unmanagedPolicy === 'progressive'
}

/** 未纳管工具在 progressive 模式下是否按已托管工具治理（可打分/反馈/发现激活）。 */
export function isGovernedUnmanaged(rec: { manifestStatus: string }, cfg: Config): boolean {
  return rec.manifestStatus === 'managed' || isProgressive(cfg)
}

/**
 * 是否 manual-only（仅手动解锁）：
 * - 已纳管：manifest.hints.unlockPolicy === 'manual'；
 * - progressive 未纳管：显式高风险动作词/宿主 destructive 标签（write/edit/patch 不算）。
 */
export function isManualOnly(
  rec: {
    name: string
    description: string
    tags: readonly string[]
    manifestStatus: string
    manifest?: { hints?: { unlockPolicy?: 'auto' | 'manual' } } | null
  },
  cfg: Config,
): boolean {
  if (rec.manifestStatus === 'managed') return rec.manifest?.hints?.unlockPolicy === 'manual'
  if (!isProgressive(cfg)) return false
  return inferUnmanagedRisky(rec.name, rec.description, rec.tags)
}

/** 是否允许自动解锁（排除 manual 与 manifest.autoUnlock=false）。 */
export function isAutoUnlockEligible(
  rec: {
    name: string
    description: string
    tags: readonly string[]
    manifestStatus: string
    manifest?: { hints?: { autoUnlock?: boolean; unlockPolicy?: 'auto' | 'manual' } } | null
  },
  cfg: Config,
): boolean {
  if (!isGovernedUnmanaged(rec, cfg)) return false
  if (isManualOnly(rec, cfg)) return false
  if (rec.manifestStatus === 'managed' && rec.manifest?.hints?.autoUnlock === false) return false
  return cfg.autoUnlock
}

/**
 * 自动常驻基础集的确定性排序键：
 * 得分越高越优先（read=3、file=2，其它核心标签不计分），再按 pluginId、name 字典序。
 * 仅未纳管、可用、非 manual/destructive、且命中 AUTO_BASE_TAGS 且不含排除标签的工具入选。
 */
export function autoBaseScore(rec: {
  name: string
  pluginId: string | null
  tags: readonly string[]
  manifestStatus?: string
}): number {
  let score = 0
  if (rec.tags.includes('read')) score += 3
  if (rec.tags.includes('file')) score += 2
  if (rec.tags.includes('search')) score += 1
  return score
}

export interface AutoBaseCandidate {
  name: string
  pluginId: string | null
  tags: readonly string[]
  manifestStatus?: string
  registered?: boolean
  availability?: { available: boolean } | null
  /** v1.24：宿主官方插件工具（动态目录来源；仅官方核心参与最小初始注入）。 */
  official?: boolean
}

export function pickAutoBase(
  all: readonly AutoBaseCandidate[],
  progressive: boolean,
  enabled: boolean,
): string[] {
  if (!progressive || !enabled) return []
  return all
    .filter((rec) => {
      if (rec.registered === false) return false
      if (rec.manifestStatus === 'managed') return false
      if (rec.availability && rec.availability.available === false) return false
      if (!rec.tags.some((t) => AUTO_BASE_TAGS.includes(t))) return false
      if (rec.tags.some((t) => AUTO_BASE_EXCLUDED_TAGS.includes(t))) return false
      return true
    })
    .map((rec) => ({
      name: rec.name,
      key: `${autoBaseScore(rec)}`,
      pluginId: rec.pluginId ?? '',
    }))
    .sort(
      (a, b) =>
        Number(b.key) - Number(a.key) || cmpStr(a.pluginId, b.pluginId) || cmpStr(a.name, b.name),
    )
    .slice(0, AUTO_BASE_MAX)
    .map((x) => x.name)
}

/** v1.22：预设作用域内找不到 read/file 核心时，允许自动常驻的只读网络/检索工具上限。 */
export const AUTO_BASE_PRESET_FALLBACK_MAX = 3
const AUTO_BASE_PRESET_FALLBACK_TAGS: readonly string[] = Object.freeze(['search', 'web', 'read'])

/**
 * v1.22：预设感知自动常驻。
 * 1. 仅在会话 Preset 真实可见的工具集合 `universe` 内挑选 read/file 核心（沿用 pickAutoBase 规则与上限）；
 * 2. 若该作用域没有 read/file 核心（如 chat 预设仅暴露 web_search/web_fetch），回退挑选最多 3 个
 *    search/web/read 类只读工具，避免强制多轮 gateway_tools 发现；
 * 3. 仍无合格候选则返回空（由内部入口 gateway_tools 承担发现，不注入作用域外工具）。
 */
export function pickPresetAutoBase(
  all: readonly AutoBaseCandidate[],
  universe: ReadonlySet<string>,
  progressive: boolean,
  enabled: boolean,
): string[] {
  if (!progressive || !enabled) return []
  const inUniverse = all.filter((rec) => universe.has(rec.name))
  const core = pickAutoBase(inUniverse, true, true)
  if (core.length > 0) return core
  const rank = (rec: AutoBaseCandidate): number => {
    let score = 0
    if (rec.tags.includes('read')) score += 3
    if (rec.tags.includes('search')) score += 2
    if (rec.tags.includes('web')) score += 1
    return score
  }
  return inUniverse
    .filter((rec) => {
      if (rec.registered === false) return false
      if (rec.manifestStatus === 'managed') return false
      if (rec.availability && rec.availability.available === false) return false
      if (!rec.tags.some((t) => AUTO_BASE_PRESET_FALLBACK_TAGS.includes(t))) return false
      if (rec.tags.some((t) => AUTO_BASE_EXCLUDED_TAGS.includes(t))) return false
      return true
    })
    .map((rec) => ({ rec, score: rank(rec) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        cmpStr(a.rec.pluginId ?? '', b.rec.pluginId ?? '') ||
        cmpStr(a.rec.name, b.rec.name),
    )
    .slice(0, AUTO_BASE_PRESET_FALLBACK_MAX)
    .map((x) => x.rec.name)
}

/** v1.24：开放准入下的最小官方核心注入上限（read / 文件检索 / 图片读取角色覆盖）。 */
export const AUTO_BASE_OPEN_MAX = 4
/** v1.24：不允许进入最小初始注入的辅助/执行/网络/知识类标签。 */
export const AUTO_BASE_OPEN_EXCLUDED_TAGS: readonly string[] = Object.freeze([
  'write',
  'shell',
  'destructive',
  'web',
  'agent',
  'task',
  'goal',
  'plan',
  'schedule',
  'code',
  'env',
  'runtime',
  'knowledge',
  'git',
  'skill',
  'mcp',
  'memory',
])

type OfficialCoreRole = 'read' | 'file-search' | 'image-read'

function officialCoreRole(
  rec: AutoBaseCandidate,
): { role: OfficialCoreRole; score: number } | null {
  if (rec.official !== true) return null
  if (rec.registered === false) return null
  if (rec.manifestStatus === 'managed') return null
  if (rec.availability && rec.availability.available === false) return null
  if (rec.tags.some((t) => AUTO_BASE_OPEN_EXCLUDED_TAGS.includes(t))) return null
  const read = rec.tags.includes('read')
  const search = rec.tags.includes('search')
  const file = rec.tags.includes('file')
  const image = rec.tags.includes('image') || rec.tags.includes('media')
  if (read && image) return { role: 'image-read', score: 96 }
  if (read && file) return { role: 'read', score: 100 }
  if (search && file) return { role: 'file-search', score: 90 }
  if (search && (rec.tags.includes('glob') || rec.tags.includes('grep')))
    return { role: 'file-search', score: 86 }
  return null
}

/**
 * v1.24：开放准入的官方核心最小注入。
 * - 仅官方来源工具可入选，不维护静态工具名表；
 * - 按能力角色覆盖去重：read 最多 1、image-read 最多 1、file-search 最多 2；
 * - 排除写入/执行/网络/知识库/环境/运行时/MCP 等辅助类标签；
 * - 无合格候选返回空（基础集仅内部入口），不回退第三方搜索/读取工具。
 */
export function pickOfficialCoreAutoBase(
  all: readonly AutoBaseCandidate[],
  universe: ReadonlySet<string> | null,
  progressive: boolean,
  enabled: boolean,
): string[] {
  if (!progressive || !enabled) return []
  const roleCap: Record<OfficialCoreRole, number> = { read: 1, 'file-search': 2, 'image-read': 1 }
  const roleCount: Record<OfficialCoreRole, number> = { read: 0, 'file-search': 0, 'image-read': 0 }
  const ranked: Array<{ rec: AutoBaseCandidate; role: OfficialCoreRole; score: number }> = []
  for (const rec of all) {
    if (universe !== null && !universe.has(rec.name)) continue
    const role = officialCoreRole(rec)
    if (!role) continue
    ranked.push({ rec, role: role.role, score: role.score })
  }
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      cmpStr(a.rec.pluginId ?? '', b.rec.pluginId ?? '') ||
      cmpStr(a.rec.name, b.rec.name),
  )
  const picked: string[] = []
  for (const item of ranked) {
    if (picked.length >= AUTO_BASE_OPEN_MAX) break
    if (roleCount[item.role] >= roleCap[item.role]) continue
    roleCount[item.role] += 1
    picked.push(item.rec.name)
  }
  return picked
}
