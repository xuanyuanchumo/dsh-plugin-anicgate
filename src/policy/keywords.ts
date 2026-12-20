import type { BlockCode, Blocked } from '../contracts.js'
import type { Config } from '../config.js'
import type { Candidate, PoolSnapshot, SignalHit } from '../model/types.js'

export function normalizeText(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

const ASCII_TERM_RE = /^[a-z0-9_.-]+$/

export function termHit(text: string, term: string): boolean {
  if (!term) return false
  if (ASCII_TERM_RE.test(term)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z0-9_])${escaped}([^a-z0-9_]|$)`, 'i').test(text)
  }
  return text.includes(term)
}

const EXPLICIT_RE = /(?:使用|调用|启用|use|call|invoke|with)\s*([a-z][a-z0-9_.-]{2,63})/gi
const BACKTICK_RE = /`([a-z][a-z0-9_.-]{2,63})`/g

/** 提取显式工具名（反引号或“使用/调用/use/call”动词短语）。 */
export function extractExplicitNames(texts: readonly string[]): string[] {
  const out = new Set<string>()
  for (const raw of texts) {
    const text = normalizeText(raw)
    for (const m of text.matchAll(BACKTICK_RE)) if (m[1]) out.add(m[1])
    for (const m of text.matchAll(EXPLICIT_RE)) if (m[1]) out.add(m[1])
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
    if (opts.active.has(name) || opts.suspended.has(name)) continue

    const signals: SignalHit[] = []
    if (explicitSet.has(name)) {
      signals.push({ kind: 'explicit', weight: 1, ref: name })
    } else if (
      allText.length > 0 &&
      (termHit(allText, name.toLowerCase()) ||
        (name.includes('.') && termHit(allText, name.split('.').pop()!.toLowerCase())))
    ) {
      signals.push({ kind: 'userName', weight: 0.9, ref: name })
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

    const nameTokens = new Set(name.split(/[_.-]/).map((t) => t.toLowerCase()))
    const kwHits = rec.keywords.filter((k) => !nameTokens.has(k) && termHit(allText, k))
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
    else if (rec.manifestStatus !== 'managed') blockedReason = 'UNMANAGED'
    else if (hints?.unlockPolicy === 'manual') blockedReason = 'MANUAL_ONLY'
    else if (hints?.autoUnlock === false || !cfg.autoUnlock) blockedReason = 'AUTO_UNLOCK_DISABLED'

    const eligible = blockedReason === undefined
    candidates.push({
      name,
      score,
      triggerRank: 0,
      signals,
      eligible,
      ...(blockedReason ? { blockedReason } : {}),
    })

    const strong = explicitSet.has(name) || signals.some((s) => s.kind === 'userName')
    if (!eligible && strong) {
      blocked.push({ name, code: blockedReason! })
      if (
        (blockedReason === 'AUTO_UNLOCK_DISABLED' || blockedReason === 'MANUAL_ONLY') &&
        rec.manifestStatus === 'managed'
      )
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
