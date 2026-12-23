import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { WorkspaceProfile } from '../contracts.js'
import type { Config } from '../config.js'
import { sha256Hex } from '../cache/sha256.js'
import type { PoolSnapshot } from '../model/types.js'
import { cmpStr, dedupe } from '../util/text.js'
import {
  PROFILE_MAX_STRIKES,
  PROFILE_MAX_SUGGESTIONS,
  PROFILE_MAX_SUPPRESSED,
  effectivePinnedLimit,
} from '../shared/limits.js'
import { USAGE_FILE } from './store.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import type { WorkspaceView } from './types.js'
import type { UsageWindowRow } from './view.js'

const DAY_MS = 86_400_000
const MAX_SESSIONS_PER_DAY = 512
const MAX_TOOLS_PER_WORKSPACE_DAY = 2000
const MAX_WORKSPACES_PER_DAY = 1024
const MAX_SUGGESTIONS = PROFILE_MAX_SUGGESTIONS
const MAX_STRIKES = PROFILE_MAX_STRIKES

export function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

export function hashKey(key: string): string {
  return sha256Hex(`tg1:ws\0${key}`).slice(0, 16)
}

/** 会话哈希：只落不可逆前缀，用于跨会话去重计数（不暴露 agent/session id）。 */
export function sessionHash(agentId: string): string {
  return sha256Hex(`tg1:session\0${agentId}`).slice(0, 16)
}

export function nextSuppress(
  prevStrikes: number,
  now: number,
  cooldownDays: number,
): { strikes: number; until: number } {
  const strikes = Math.min(MAX_STRIKES, prevStrikes + 1)
  const factor = Math.min(2 ** (strikes - 1), 4)
  return { strikes, until: now + factor * cooldownDays * DAY_MS }
}

export interface AutoPullEligibility {
  eligible: boolean
  reason?:
    | 'not-managed'
    | 'manual-policy'
    | 'destructive'
    | 'out-of-scope'
    | 'pinned'
    | 'suppressed'
    | 'auto-disabled'
    | 'unavailable'
}

/** 自动拉取资格判定（11 §7.4 elig()）。 */
export function eligibilityForAutoPull(
  name: string,
  view: WorkspaceView,
  prof: WorkspaceProfile,
  pool: PoolSnapshot,
  cfg: Config,
  now: number,
): AutoPullEligibility {
  if (!cfg.autoUnlock) return { eligible: false, reason: 'auto-disabled' }
  if (prof.mode !== 'custom') return { eligible: false, reason: 'not-managed' }
  const rec = pool.byName.get(name)
  if (!rec || !rec.registered) return { eligible: false, reason: 'not-managed' }
  if (rec.availability !== null && !rec.availability.available)
    return { eligible: false, reason: 'unavailable' }
  if (rec.manifestStatus !== 'managed' || rec.manifest === null)
    return { eligible: false, reason: 'not-managed' }
  if (rec.manifest.hints?.unlockPolicy === 'manual' || rec.manifest.hints?.autoUnlock === false)
    return { eligible: false, reason: 'manual-policy' }
  if (rec.manifest.hints?.baseCandidate === true || cfg.baseTools.includes(name))
    return { eligible: false, reason: 'pinned' }
  if (rec.tags.includes('destructive')) return { eligible: false, reason: 'destructive' }
  const allowed = view.allowed.has(name) && !view.denied.has(name)
  if (!allowed) return { eligible: false, reason: 'out-of-scope' }
  if (prof.pinned.some((p) => p.tool === name)) return { eligible: false, reason: 'pinned' }
  if (prof.suppressed.some((s) => s.tool === name && s.until > now))
    return { eligible: false, reason: 'suppressed' }
  return { eligible: true }
}

export interface SuggestionUpdate {
  tool: string
  calls: number
  sessions: number
}

export interface AutoPullOutcome {
  /** 新增建议（仅 suggest 模式）；auto 模式恒为空数组。 */
  suggestions: SuggestionUpdate[]
  promote: string | null
  /** v1.10：已有建议的窗口计数刷新（仅在非空时出现，保持旧返回值深比较兼容）。 */
  refreshed?: SuggestionUpdate[]
  /** v1.10：前提失效（工具删除/范围收紧/denied/pinned/manual/suppressed/低于阈值）被移除的建议。 */
  pruned?: string[]
}

interface UsageRow {
  calls: number
  sessions: string[]
}

/** day → workspaceKeyHash → tool → row（v2：按工作空间隔离统计，避免跨空间污染自动拉取与面板窗口）。 */
type UsageDays = Record<string, Record<string, Record<string, UsageRow>>>

function sanitizeRow(row: unknown): UsageRow | null {
  if (typeof row !== 'object' || row === null) return null
  const r = row as { calls?: unknown; sessions?: unknown }
  if (typeof r.calls !== 'number' || !Number.isFinite(r.calls) || !Array.isArray(r.sessions))
    return null
  return {
    calls: Math.max(0, Math.floor(r.calls)),
    sessions: dedupe(
      r.sessions
        .filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 32)
        .map((s) => s.slice(0, 32)),
    ).slice(0, MAX_SESSIONS_PER_DAY),
  }
}

/**
 * 使用统计与自动拉取（12 A15）：
 * - 按工作空间哈希隔离；会话结束（agent/disposed）后评估，窗口内 calls/sessions 达阈值且 elig() 通过
 * - `suggest`：写入 profile.suggestions；`auto`：建议提升一个（受 maxPerWeek 与 maxPinnedTools 限制）
 * - `workspace-usage.json` best-effort：损坏直接重建，不影响策略；v1 旧文件仅继承 promotions（v1 日计数无空间归属）
 */
export class WorkspaceUsageTracker {
  private days: UsageDays = {}
  private promotions: Array<{ day: string; tool: string; workspaceKeyHash: string }> = []
  private dirty = false
  private saveChain: Promise<void> = Promise.resolve()

  constructor(private readonly dataDir: () => string) {}

  async load(): Promise<void> {
    try {
      const file = join(this.dataDir(), USAGE_FILE)
      const st = await fs.lstat(file)
      if (!st.isFile() || st.isSymbolicLink() || st.size > 4 * 1024 * 1024)
        throw new Error('usage file invalid')
      const text = await fs.readFile(file, 'utf8')
      const raw = JSON.parse(text) as {
        schemaVersion?: unknown
        days?: unknown
        promotions?: unknown
      }
      this.days = {}
      if (raw && raw.schemaVersion === 2 && raw.days && typeof raw.days === 'object') {
        let dayCount = 0
        for (const [day, workspaces] of Object.entries(raw.days as Record<string, unknown>)) {
          if (dayCount >= 64) break
          if (
            !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
            typeof workspaces !== 'object' ||
            workspaces === null
          )
            continue
          const dayBucket: Record<string, Record<string, UsageRow>> = {}
          let wsCount = 0
          for (const [wsHash, tools] of Object.entries(workspaces as Record<string, unknown>)) {
            if (wsCount >= MAX_WORKSPACES_PER_DAY) break
            if (!/^[0-9a-f]{8,32}$/.test(wsHash) || typeof tools !== 'object' || tools === null)
              continue
            const toolBucket: Record<string, UsageRow> = {}
            let toolCount = 0
            for (const [tool, row] of Object.entries(tools as Record<string, unknown>)) {
              if (toolCount >= MAX_TOOLS_PER_WORKSPACE_DAY) break
              if (!TOOL_NAME_RE.test(tool)) continue
              const clean = sanitizeRow(row)
              if (clean) {
                toolBucket[tool] = clean
                toolCount += 1
              }
            }
            dayBucket[wsHash] = toolBucket
            wsCount += 1
          }
          this.days[day] = dayBucket
          dayCount += 1
        }
      }
      if (Array.isArray(raw?.promotions)) {
        this.promotions = (raw.promotions as unknown[])
          .filter((p): p is { day: string; tool: string; workspaceKeyHash: string } => {
            if (typeof p !== 'object' || p === null) return false
            const row = p as { day?: unknown; tool?: unknown; workspaceKeyHash?: unknown }
            return (
              typeof row.day === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(row.day) &&
              typeof row.tool === 'string' &&
              TOOL_NAME_RE.test(row.tool) &&
              typeof row.workspaceKeyHash === 'string' &&
              /^[0-9a-f]{8,32}$/.test(row.workspaceKeyHash)
            )
          })
          .slice(-200)
      }
    } catch {
      this.days = {}
      this.promotions = []
    }
  }

  /**
   * 记录一次工具调用（pre-execute 放行分支调用）。
   * @param workspaceHash 工作空间 key 哈希（由 hashKey(profile.key) 得到）
   * @param sessionHash 会话哈希（不可逆，仅用于当日会话去重）
   */
  recordUsage(workspaceHash: string, sessionHash: string, tool: string, now: number): void {
    if (!workspaceHash || !sessionHash || !tool) return
    const day = dayKey(now)
    const dayBucket = (this.days[day] ??= {})
    if (!dayBucket[workspaceHash] && Object.keys(dayBucket).length >= MAX_WORKSPACES_PER_DAY) return
    const wsBucket = (dayBucket[workspaceHash] ??= {})
    let row = wsBucket[tool]
    if (!row) {
      // 有界：每工作空间每日最多 500 个工具计数项，超限按最旧插入淘汰
      if (Object.keys(wsBucket).length >= MAX_TOOLS_PER_WORKSPACE_DAY) {
        const oldest = Object.keys(wsBucket)[0]
        if (oldest !== undefined) delete wsBucket[oldest]
      }
      row = { calls: 0, sessions: [] }
      wsBucket[tool] = row
    }
    row.calls += 1
    if (!row.sessions.includes(sessionHash) && row.sessions.length < MAX_SESSIONS_PER_DAY)
      row.sessions.push(sessionHash)
    this.dirty = true
  }

  /** 统计窗口（过去 windowDays 个自然日；含今日）；v1.9 修正 off-by-one（旧实现多算 1 天）。 */
  window(now: number, windowDays: number, workspaceHash?: string): Map<string, UsageWindowRow> {
    const span = Math.max(1, Math.floor(Number.isFinite(windowDays) ? windowDays : 1))
    const startDay = dayKey(now - (span - 1) * DAY_MS)
    const endDay = dayKey(now)
    const out = new Map<string, { calls: number; sessions: Set<string> }>()
    for (const [day, dayBucket] of Object.entries(this.days)) {
      if (day < startDay || day > endDay) continue
      const scopes = workspaceHash
        ? dayBucket[workspaceHash]
          ? [dayBucket[workspaceHash]!]
          : []
        : Object.values(dayBucket)
      for (const tools of scopes) {
        for (const [tool, row] of Object.entries(tools)) {
          const cur = out.get(tool) ?? { calls: 0, sessions: new Set<string>() }
          cur.calls += row.calls
          for (const s of row.sessions) cur.sessions.add(s)
          out.set(tool, cur)
        }
      }
    }
    const result = new Map<string, UsageWindowRow>()
    for (const [tool, row] of out)
      result.set(tool, { calls: row.calls, sessions: row.sessions.size })
    return result
  }

  /** 评估自动拉取候选（纯计算，不修改 profile；只统计该工作空间自身的调用）。 */
  evaluate(
    view: WorkspaceView,
    prof: WorkspaceProfile | null,
    pool: PoolSnapshot,
    cfg: Config,
    now: number,
  ): AutoPullOutcome {
    const empty: AutoPullOutcome = { suggestions: [], promote: null }
    if (!prof || prof.mode !== 'custom') return empty
    const mode = prof.autoPull?.mode ?? cfg.workspace.autoPull.mode
    if (mode === 'off' || cfg.workspace.autoPull.mode === 'off') return empty
    const win = this.window(now, cfg.workspace.autoPull.windowDays, hashKey(prof.key))
    const eligible = new Map<string, UsageWindowRow>()
    for (const [name, u] of win) {
      if (
        u.calls < cfg.workspace.autoPull.minCalls ||
        u.sessions < cfg.workspace.autoPull.minSessions
      )
        continue
      if (!eligibilityForAutoPull(name, view, prof, pool, cfg, now).eligible) continue
      eligible.set(name, u)
    }
    const sortedCands = [...eligible.entries()].sort(
      (a, b) => b[1].calls - a[1].calls || b[1].sessions - a[1].sessions || cmpStr(a[0], b[0]),
    )
    // v1.10：已有建议先按当前窗口/资格刷新或剔除，避免陈旧的 calls/sessions 与失效前提长期残留
    const existingTools = new Set<string>()
    const refreshed: SuggestionUpdate[] = []
    const pruned: string[] = []
    for (const s of prof.suggestions) {
      if (existingTools.has(s.tool)) {
        pruned.push(s.tool)
        continue
      }
      const u = eligible.get(s.tool)
      if (!u) {
        pruned.push(s.tool)
        continue
      }
      existingTools.add(s.tool)
      if (s.calls !== u.calls || s.sessions !== u.sessions)
        refreshed.push({ tool: s.tool, calls: u.calls, sessions: u.sessions })
    }
    const additions: SuggestionUpdate[] =
      mode === 'suggest'
        ? sortedCands
            .filter(([name]) => !existingTools.has(name))
            .slice(0, Math.max(0, MAX_SUGGESTIONS - existingTools.size))
            .map(([tool, u]) => ({ tool, calls: u.calls, sessions: u.sessions }))
        : []
    if (mode === 'suggest') {
      return {
        suggestions: additions,
        promote: null,
        ...(refreshed.length > 0 ? { refreshed } : {}),
        ...(pruned.length > 0 ? { pruned } : {}),
      }
    }
    // auto：每周限频 + maxPinnedTools 限制；每次只提升一个
    let promote: string | null = null
    if (
      this.promotions7d(hashKey(prof.key), now) < cfg.workspace.autoPull.maxPerWeek &&
      prof.pinned.length < effectivePinnedLimit(cfg.workspace.maxPinnedTools, 0)
    ) {
      promote =
        sortedCands.find(
          ([name]) => eligibilityForAutoPull(name, view, prof, pool, cfg, now).eligible,
        )?.[0] ?? null
    }
    return {
      suggestions: [],
      promote,
      ...(refreshed.length > 0 ? { refreshed } : {}),
      ...(pruned.length > 0 ? { pruned } : {}),
    }
  }

  promotions7d(keyHash: string, now: number): number {
    // v1.9：滚动 7 个自然日（今日 + 前 6 日），旧实现多算 1 天；v1.11 排除未来日期项
    const cutoff = dayKey(now - 6 * DAY_MS)
    const today = dayKey(now)
    return this.promotions.filter(
      (p) => p.workspaceKeyHash === keyHash && p.day >= cutoff && p.day <= today,
    ).length
  }

  /**
   * v1.9：计算应被闲置降级（idleDemoteDays）的自动晋升工具名。
   * 仅处理 `source==='auto'` 的常驻项（用户手动/采纳项永不自动移除）；晋升已满 idleDemoteDays 且在近 idleDemoteDays 个自然日内零调用。
   */
  idleAutoDemote(prof: WorkspaceProfile, cfg: Config, now: number): string[] {
    const days = cfg.workspace.autoPull.idleDemoteDays
    if (!Number.isFinite(days) || days <= 0 || prof.mode !== 'custom') return []
    const span = Math.floor(days)
    const cutoffSince = now - span * DAY_MS
    const win = this.window(now, span, hashKey(prof.key))
    return prof.pinned
      .filter(
        (p) => p.source === 'auto' && p.since <= cutoffSince && (win.get(p.tool)?.calls ?? 0) === 0,
      )
      .map((p) => p.tool)
      .sort(cmpStr)
  }

  /** 从 pinned 移除闲置自动常驻项（返回新 profile；不修改入参）。 */
  static withIdleDemoted(
    prof: WorkspaceProfile,
    tools: readonly string[],
    now: number,
  ): WorkspaceProfile {
    if (tools.length === 0) return prof
    const drop = new Set(tools)
    const pinned = prof.pinned.filter((p) => !(p.source === 'auto' && drop.has(p.tool)))
    if (pinned.length === prof.pinned.length) return prof
    return { ...prof, pinned, revision: prof.revision + 1, updatedAt: now }
  }

  recordPromotion(prof: WorkspaceProfile, tool: string, now: number): void {
    this.promotions.push({ day: dayKey(now), tool, workspaceKeyHash: hashKey(prof.key) })
    if (this.promotions.length > 200) this.promotions = this.promotions.slice(-200)
    this.dirty = true
  }

  /** 追加建议（上限 32，去重；返回新 profile 对象）。 */
  static withSuggestion(
    prof: WorkspaceProfile,
    tool: string,
    calls: number,
    sessions: number,
    now: number,
  ): WorkspaceProfile {
    if (prof.suggestions.some((s) => s.tool === tool)) return prof
    const suggestions = [...prof.suggestions, { tool, calls, sessions, at: now }].slice(
      -MAX_SUGGESTIONS,
    )
    return { ...prof, suggestions }
  }

  /**
   * v1.10：一次性应用建议生命周期变化（新增 + 计数刷新 + 失效剔除），供 evaluateAutoPull 原子提交；
   * 不改变 profile.revision（建议为系统元数据，用户草稿 If-Match 不被后台评估打断）。
   */
  static withSuggestionChanges(
    prof: WorkspaceProfile,
    additions: readonly SuggestionUpdate[],
    refreshed: readonly SuggestionUpdate[],
    pruned: readonly string[],
    now: number,
  ): WorkspaceProfile {
    const refreshMap = new Map(refreshed.map((s) => [s.tool, s]))
    const pruneSet = new Set(pruned)
    const out: WorkspaceProfile['suggestions'] = []
    const seen = new Set<string>()
    for (const s of prof.suggestions) {
      if (pruneSet.has(s.tool) || seen.has(s.tool)) continue
      seen.add(s.tool)
      const rf = refreshMap.get(s.tool)
      out.push(rf ? { ...s, calls: rf.calls, sessions: rf.sessions } : s)
    }
    for (const a of additions) {
      if (seen.has(a.tool)) continue
      seen.add(a.tool)
      out.push({ tool: a.tool, calls: a.calls, sessions: a.sessions, at: now })
    }
    const trimmed = out.slice(-MAX_SUGGESTIONS)
    if (JSON.stringify(trimmed) === JSON.stringify(prof.suggestions)) return prof
    return { ...prof, suggestions: trimmed }
  }

  static withAcceptedSuggestion(
    prof: WorkspaceProfile,
    tool: string,
    now: number,
  ): WorkspaceProfile {
    const inserted = prof.pinned.some((p) => p.tool === tool)
      ? prof.pinned
      : [...prof.pinned, { tool, source: 'adopted' as const, since: now }]
    return {
      ...prof,
      pinned: inserted,
      suggestions: prof.suggestions.filter((s) => s.tool !== tool),
      revision: prof.revision + 1,
      updatedAt: now,
    }
  }

  static withDismissSuggestion(
    prof: WorkspaceProfile,
    tool: string,
    now: number,
    cooldownDays: number,
  ): WorkspaceProfile {
    const prev = prof.suppressed.find((s) => s.tool === tool)
    const next = nextSuppress(prev?.strikes ?? 0, now, cooldownDays)
    // v1.10：清理过期项并限制总量 ≤128，保证 profile 始终通过持久化校验
    const kept = prof.suppressed.filter((s) => s.tool !== tool && s.until >= now)
    const suppressed = [...kept, { tool, until: next.until, strikes: next.strikes }].slice(
      -PROFILE_MAX_SUPPRESSED,
    )
    return {
      ...prof,
      suggestions: prof.suggestions.filter((s) => s.tool !== tool),
      suppressed,
      revision: prof.revision + 1,
      updatedAt: now,
    }
  }

  /** best-effort 落盘（不影响策略返回）。retentionDays 默认窗口 14+2=16 天，最大 30 天。 */
  flush(now: number, retentionDays = 16): Promise<void> {
    if (!this.dirty) return Promise.resolve()
    this.dirty = false
    const keep = Math.max(2, Math.min(30, Math.floor(retentionDays)))
    // v1.9：保留 keep 个自然日（含今日）
    const cutoff = dayKey(now - (keep - 1) * DAY_MS)
    for (const day of Object.keys(this.days)) if (day < cutoff) delete this.days[day]
    const data = JSON.stringify({
      schemaVersion: 2,
      days: this.days,
      promotions: this.promotions,
    })
    this.saveChain = this.saveChain.then(async () => {
      let tmp: string | null = null
      try {
        const dir = this.dataDir()
        await fs.mkdir(dir, { recursive: true, mode: 0o700 })
        await fs.chmod(dir, 0o700).catch(() => {})
        tmp = join(dir, `.usage.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`)
        await fs.writeFile(tmp, data, { encoding: 'utf8', mode: 0o600 })
        await fs.rename(tmp, join(dir, USAGE_FILE))
        tmp = null
        await fs.chmod(join(dir, USAGE_FILE), 0o600).catch(() => {})
      } catch {
        // v1.8：best-effort 失败恢复脏标记，后续 flush 自动重试（避免静默丢失统计）
        // v1.11：写入/重命名失败时清理遗留临时文件
        if (tmp) await fs.rm(tmp, { force: true }).catch(() => {})
        this.dirty = true
      }
    })
    return this.saveChain
  }
}
