import type { BlockCode, Blocked } from '../contracts.js'
import type { Config } from '../config.js'
import type { Candidate, PoolSnapshot, SignalHit } from '../model/types.js'
import { toolNameTokens } from '../shared/tool-name.js'
import { normalizeText, termHit } from '../shared/text-match.js'
import { isManualOnly, isProgressive } from '../pool/derive.js'

export { normalizeText, termHit } from '../shared/text-match.js'

const EXPLICIT_RE = /(?:使用|调用|启用|use|call|invoke|with)\s*([a-z][a-z0-9_.-]{2,63})/gi
const BACKTICK_RE = /`([A-Za-z][A-Za-z0-9_.-]{1,63})`/g
const GENERIC_NAME_TOKENS = new Set([
  'get',
  'set',
  'list',
  'add',
  'new',
  'run',
  'use',
  'call',
  'all',
  'tool',
  'tools',
  'status',
  'info',
  'view',
  'create',
  'update',
  'delete',
  'remove',
  'open',
  'close',
  'start',
  'stop',
  'show',
  'check',
  'inspect',
  'manage',
  'query',
  'fetch',
  'read',
  'write',
  'edit',
  'search',
  'find',
  'task',
  'data',
  'file',
  'files',
  'user',
])

/** 提取显式工具名（反引号或“使用/调用/use/call”动词短语；保留大小写不敏感的索引）。 */
export function extractExplicitNames(texts: readonly string[]): string[] {
  const out = new Set<string>()
  for (const raw of texts) {
    const text = normalizeText(raw)
    const original = raw.normalize('NFKC')
    for (const m of original.matchAll(BACKTICK_RE)) if (m[1]) out.add(m[1].toLowerCase())
    for (const m of text.matchAll(EXPLICIT_RE)) if (m[1]) out.add(m[1].toLowerCase())
  }
  return [...out]
}

export interface ScoreOptions {
  allowed: ReadonlySet<string> | null
  /** 会话级用户禁用集（state.denied） */
  denied: ReadonlySet<string>
  /** 工作空间硬禁止集 denied(w)（v1.4 独立传入，保证 USER_DENIED 与 WORKSPACE_DENIED 不混淆） */
  workspaceDenied?: ReadonlySet<string>
  active: ReadonlySet<string>
  suspended: ReadonlySet<string>
  workspaceCustom: boolean
  /** v1.23：会话预设作用域；提供时作用域外工具不参与候选评分/解锁/阻塞提示。 */
  presetUniverse?: ReadonlySet<string> | null
}

export interface ScoreResult {
  candidates: Candidate[]
  blocked: Blocked[]
  manualOnly: string[]
  explicit: string[]
}

/**
 * 规则+关键词打分（12 A4）：候选评分 `score = min(1, 1 - Π(1 - w_i))`，不依赖词频饱和。
 * 仅返回分数 > 0 的候选；`eligible=false` 的候选保留以给出可解释的 blocked 原因。
 */
export function scoreCandidates(
  pool: PoolSnapshot,
  cfg: Config,
  texts: readonly string[],
  opts: ScoreOptions,
): ScoreResult {
  const allText = normalizeText(texts.join('\n'))
  const explicit = extractExplicitNames(texts)
  const explicitSet = new Set(explicit)
  const blocked: Blocked[] = []
  const manualOnly: string[] = []
  const candidates: Candidate[] = []

  // 标签词表：tag → 归一化词列表
  const tagTerms = new Map<string, string[]>()
  for (const [tag, words] of Object.entries(cfg.synonyms)) {
    tagTerms.set(tag, [normalizeText(tag), ...words.map(normalizeText)])
  }

  for (const name of pool.names) {
    const rec = pool.byName.get(name)!
    if (!rec.registered) continue
    if (rec.availability !== null && !rec.availability.available) continue
    if (opts.presetUniverse && !opts.presetUniverse.has(name)) continue
    if (opts.active.has(name) || opts.suspended.has(name)) continue

    const signals: SignalHit[] = []
    const nameLower = name.toLowerCase()
    const explicitHit = explicitSet.has(nameLower)
    if (explicitHit) {
      signals.push({ kind: 'explicit', weight: 1, ref: name })
    } else if (
      allText.length > 0 &&
      (termHit(allText, nameLower) ||
        (name.includes('.') && termHit(allText, name.split('.').pop()!.toLowerCase())))
    ) {
      signals.push({ kind: 'userName', weight: 0.9, ref: name })
    }
    const nameTokens = toolNameTokens(name)
    if (
      allText.length > 0 &&
      !explicitHit &&
      signals.length === 0 &&
      nameTokens.some((t) => t.length >= 3 && !GENERIC_NAME_TOKENS.has(t) && termHit(allText, t))
    ) {
      // v1.20：复合工具名（camelCase/snake_case）的显著词元命中（如 weather / vault / analyze）
      const token = nameTokens.find(
        (t) => t.length >= 3 && !GENERIC_NAME_TOKENS.has(t) && termHit(allText, t),
      )
      if (token) signals.push({ kind: 'nameToken', weight: 0.75, ref: token })
    }

    const tagHits: string[] = []
    for (const tag of rec.tags) {
      const terms = tagTerms.get(tag) ?? [normalizeText(tag)]
      if (terms.some((t) => termHit(allText, t))) tagHits.push(tag)
    }
    if (tagHits.length > 0) {
      const w = Math.min(0.8, 0.5 + 0.15 * (tagHits.length - 1))
      signals.push({ kind: 'tag', weight: w, ref: tagHits[0]! })
    }

    const nameTokenSet = new Set(nameTokens)
    const kwHits = rec.keywords.filter((k) => !nameTokenSet.has(k) && termHit(allText, k))
    if (kwHits.length > 0) {
      const w = Math.min(0.6, 0.35 + 0.15 * (kwHits.length - 1))
      signals.push({ kind: 'keyword', weight: w, ref: kwHits[0]! })
    }

    if (signals.length === 0) continue

    // 合并：1 - Π(1 - w_i)
    let remain = 1
    for (const s of signals) remain *= 1 - s.weight
    const score = Math.round(Math.min(1, 1 - remain) * 100) / 100

    let blockedReason: BlockCode | undefined
    const hints = rec.manifest?.hints
    if (opts.denied.has(name)) blockedReason = 'USER_DENIED'
    else if (opts.workspaceDenied?.has(name)) blockedReason = 'WORKSPACE_DENIED'
    else if (opts.allowed !== null && !opts.allowed.has(name))
      blockedReason = 'WORKSPACE_SCOPE_BLOCKED'
    else if (rec.manifestStatus !== 'managed' && !isProgressive(cfg)) blockedReason = 'UNMANAGED'
    else if (isManualOnly(rec, cfg)) blockedReason = 'MANUAL_ONLY'
    else if ((rec.manifestStatus === 'managed' && hints?.autoUnlock === false) || !cfg.autoUnlock)
      blockedReason = 'AUTO_UNLOCK_DISABLED'

    const eligible = blockedReason === undefined
    candidates.push({
      name,
      score,
      triggerRank: 0,
      signals,
      eligible,
      ...(blockedReason ? { blockedReason } : {}),
    })

    const strong =
      explicitHit || signals.some((s) => s.kind === 'userName' || s.kind === 'nameToken')
    if (!eligible && strong) {
      blocked.push({ name, code: blockedReason! })
      if (blockedReason === 'AUTO_UNLOCK_DISABLED' || blockedReason === 'MANUAL_ONLY')
        manualOnly.push(name)
    } else if (
      !eligible &&
      (blockedReason === 'AUTO_UNLOCK_DISABLED' || blockedReason === 'MANUAL_ONLY')
    ) {
      manualOnly.push(name)
    } else if (eligible && !cfg.autoUnlock && strong) {
      manualOnly.push(name)
    }
  }

  const eligible = candidates
    .filter((c) => c.eligible)
    .sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1))
  eligible.forEach((c, i) => {
    c.triggerRank = i + 1
  })
  const ineligible = candidates
    .filter((c) => !c.eligible)
    .sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1))
  return {
    candidates: [...eligible, ...ineligible],
    blocked,
    manualOnly: [...new Set(manualOnly)],
    explicit,
  }
}
