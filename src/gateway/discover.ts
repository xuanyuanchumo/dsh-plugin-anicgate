/**
 * v1.30：按需发现（gateway_tools search/list）纯函数域（从 gateway/core.ts 拆分）。
 * 负责文本净化、查询词扩展与工具打分排序；会话级可发现性（禁止/范围/预设 universe）由核心以
 * `isDiscoverable` 回调注入，模块自身不读写会话存储。
 */
import type { GatewayToolSearchItem } from '../contracts.js'
import type { Config } from '../config.js'
import type { ToolRecord, PoolSnapshot } from '../model/types.js'
import { isManualOnly } from '../pool/derive.js'
import { normalizeText, termHit } from '../policy/keywords.js'
import { toolNameTokens } from '../shared/tool-name.js'
import { cmpStr } from '../util/text.js'

/** 去除控制字符并压缩空白，限长截断（发现结果描述净化）。 */
export function sanitizeDiscoverText(raw: string, max: number): string {
  let cleaned = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    cleaned += code <= 0x1f || code === 0x7f ? ' ' : raw[i]
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, max)
}

/** 查询词扩展：原始 token + 命中同义词组后的标签与词条（上限 64）。 */
export function expandQueryTerms(query: string, synonyms: Config['synonyms']): string[] {
  const q = normalizeText(query).slice(0, 240)
  const out = new Set<string>()
  for (const token of q.split(/\s+/)) {
    if (token.length >= 2 && token.length <= 32) out.add(token)
  }
  for (const [tagRaw, words] of Object.entries(synonyms)) {
    const tag = tagRaw.toLowerCase()
    const terms = [tag, ...words.map((w) => normalizeText(String(w)))]
    const hit = terms.some((t) => {
      if (!t) return false
      if (t.length === 1 && /^[\u3400-\u9fff]$/.test(t)) return q.includes(t)
      return t.length >= 2 && termHit(q, t)
    })
    if (!hit) continue
    out.add(tag)
    for (const t of terms) if (t.length >= 2) out.add(t)
  }
  return [...out].slice(0, 64)
}

export interface DiscoverSearchInput {
  cfg: Config
  pool: PoolSnapshot
  visible: ReadonlySet<string>
  query: string
  limit: number
  /** 会话级可发现性过滤（用户/工作空间禁止、PTC 直通、预设 universe）。 */
  isDiscoverable: (rec: ToolRecord) => boolean
}

/** v1.20/v1.23：工具搜索打分排序（名称/标签/关键词/描述命中；稳定按名称升序兜底）。 */
export function searchDiscoverItems(input: DiscoverSearchInput): {
  items: GatewayToolSearchItem[]
  matched: number
} {
  const { cfg, pool, visible, query, limit } = input
  const q = normalizeText(query).slice(0, 240)
  const qTokens = q.split(/\s+/).filter((t) => t.length >= 2 && t.length <= 32)
  const expanded = new Set(expandQueryTerms(query, cfg.synonyms))
  const rows: Array<{ item: GatewayToolSearchItem; score: number }> = []
  for (const rec of pool.all) {
    if (!rec.registered || pool.internalNames.includes(rec.name)) continue
    if (rec.availability !== null && !rec.availability.available) continue
    if (!input.isDiscoverable(rec)) continue
    const nameLower = rec.name.toLowerCase()
    const tokens = toolNameTokens(rec.name)
    const desc = normalizeText(rec.description.slice(0, 4000))
    let score = 0
    if (q === nameLower || termHit(q, nameLower)) score += 12
    else {
      const tokenHits = tokens.filter((t) => t.length >= 3 && expanded.has(t))
      score += Math.min(8, tokenHits.length * 4)
    }
    const tagHits: string[] = []
    for (const tag of rec.tags) {
      const tagLower = tag.toLowerCase()
      const terms = [tagLower, ...(cfg.synonyms[tagLower] ?? []).map(normalizeText)]
      if (expanded.has(tagLower) || terms.some((t) => t.length >= 2 && termHit(q, t)))
        tagHits.push(tagLower)
    }
    score += Math.min(9, tagHits.length * 3)
    const kwHits = rec.keywords.filter(
      (k) => !tokens.includes(k) && (expanded.has(k) || termHit(q, k)),
    )
    score += Math.min(6, kwHits.length * 1.5)
    for (const t of qTokens) {
      if (t.length >= 2 && termHit(desc, t)) score += 1
    }
    if (score <= 0) continue
    const manual = isManualOnly(rec, cfg)
    rows.push({
      score,
      item: {
        name: rec.name,
        pluginId: rec.pluginId,
        description: sanitizeDiscoverText(rec.description, 180),
        tags: [...rec.tags],
        active: visible.has(rec.name),
        available: true,
        manual,
      },
    })
  }
  rows.sort((a, b) => b.score - a.score || cmpStr(a.item.name, b.item.name))
  return { items: rows.slice(0, limit).map((r) => r.item), matched: rows.length }
}

export interface DiscoverListInput {
  cfg: Config
  pool: PoolSnapshot
  visible: ReadonlySet<string>
  limit: number
  isDiscoverable: (rec: ToolRecord) => boolean
}

/** v1.20：按插件/名称稳定排序的全部可发现工具（无关键词）。 */
export function listDiscoverItems(input: DiscoverListInput): {
  items: GatewayToolSearchItem[]
  total: number
} {
  const { cfg, pool, visible, limit } = input
  const eligible = pool.all
    .filter(
      (rec) =>
        rec.registered &&
        !pool.internalNames.includes(rec.name) &&
        (rec.availability === null || rec.availability.available) &&
        input.isDiscoverable(rec),
    )
    .sort((a, b) => cmpStr(a.pluginId ?? '~', b.pluginId ?? '~') || cmpStr(a.name, b.name))
  const items: GatewayToolSearchItem[] = eligible.slice(0, limit).map((rec) => ({
    name: rec.name,
    pluginId: rec.pluginId,
    description: sanitizeDiscoverText(rec.description, 120),
    tags: [...rec.tags],
    active: visible.has(rec.name),
    available: true,
    manual: isManualOnly(rec, cfg),
  }))
  return { items, total: eligible.length }
}
