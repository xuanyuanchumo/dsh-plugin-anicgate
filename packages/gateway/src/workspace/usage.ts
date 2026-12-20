import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { WorkspaceProfile } from '../contracts.js'
import type { Config } from '../config.js'
import { sha256Hex } from '../cache/sha256.js'
import type { PoolSnapshot } from '../model/types.js'
import { cmpStr, dedupe } from '../util/text.js'
import { USAGE_FILE } from './store.js'
import type { WorkspaceView } from './types.js'
import type { UsageWindowRow } from './view.js'

const DAY_MS = 86_400_000
const MAX_SESSIONS_PER_DAY = 64
const MAX_SUGGESTIONS = 32
const MAX_STRIKES = 8

export function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

export function hashKey(key: string): string {
  return sha256Hex(`tg1:ws\0${key}`).slice(0, 16)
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
  if (rec.manifest.hints?.baseCandidate === true) return { eligible: false, reason: 'pinned' }
  if (rec.tags.includes('destructive')) return { eligible: false, reason: 'destructive' }
  const allowed = view.allowed.has(name) && !view.denied.has(name)
  if (!allowed) return { eligible: false, reason: 'out-of-scope' }
  if (prof.pinned.some((p) => p.tool === name)) return { eligible: false, reason: 'pinned' }
  if (prof.suppressed.some((s) => s.tool === name && s.until > now))
    return { eligible: false, reason: 'suppressed' }
  return { eligible: true }
}

export interface AutoPullOutcome {
  suggestions: Array<{ tool: string; calls: number; sessions: number }>
  promote: string | null
}

/**
 * 使用统计与自动拉取（12 A15）：
 * - 会话结束（agent/disposed）后评估；窗口内 calls/sessions 达阈值且 elig() 通过
 * - `suggest`：写入 profile.suggestions；`auto`：建议提升一个（受 maxPerWeek 与 maxPinnedTools 限制）
 * - `workspace-usage.json` best-effort：损坏直接重建，不影响策略
 */
export class WorkspaceUsageTracker {
  private days: Record<string, Record<string, { calls: number; sessions: string[] }>> = {}
  private promotions: Array<{ day: string; tool: string; workspaceKeyHash: string }> = []
  private dirty = false
  private saveChain: Promise<void> = Promise.resolve()

  constructor(private readonly dataDir: () => string) {}

  async load(): Promise<void> {
    try {
      const text = await fs.readFile(join(this.dataDir(), USAGE_FILE), 'utf8')
      const raw = JSON.parse(text) as {
        schemaVersion?: unknown
        days?: unknown
        promotions?: unknown
      }
      if (raw && raw.schemaVersion === 1 && raw.days && typeof raw.days === 'object') {
        for (const [day, tools] of Object.entries(raw.days as Record<string, unknown>)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof tools !== 'object' || tools === null)
            continue
          const bucket: Record<string, { calls: number; sessions: string[] }> = {}
          for (const [tool, row] of Object.entries(tools as Record<string, unknown>)) {
            if (typeof row !== 'object' || row === null) continue
            const r = row as { calls?: unknown; sessions?: unknown }
            if (
              typeof r.calls === 'number' &&
              Number.isFinite(r.calls) &&
              Array.isArray(r.sessions)
            ) {
              bucket[tool] = {
                calls: Math.max(0, Math.floor(r.calls)),
                sessions: r.sessions
                  .filter((s): s is string => typeof s === 'string')
                  .slice(0, MAX_SESSIONS_PER_DAY),
              }
            }
          }
          this.days[day] = bucket
        }
      }
      if (Array.isArray(raw?.promotions)) {
        this.promotions = (raw.promotions as unknown[])
          .filter(
            (p): p is { day: string; tool: string; workspaceKeyHash: string } =>
              typeof p === 'object' &&
              p !== null &&
              typeof (p as { day?: unknown }).day === 'string' &&
              typeof (p as { tool?: unknown }).tool === 'string' &&
              typeof (p as { workspaceKeyHash?: unknown }).workspaceKeyHash === 'string',
          )
          .slice(-200)
      }
    } catch {
      this.days = {}
      this.promotions = []
    }
  }

  /** 记录一次工具调用（pre-execute 放行分支调用；按会话哈希去重当日 sessions）。 */
  recordUsage(sessionHash: string, tool: string, now: number): void {
    const day = dayKey(now)
    const bucket = (this.days[day] ??= {})
    const row = (bucket[tool] ??= { calls: 0, sessions: [] })
    row.calls += 1
    if (!row.sessions.includes(sessionHash) && row.sessions.length < MAX_SESSIONS_PER_DAY)
      row.sessions.push(sessionHash)
    this.dirty = true
  }

  /** 统计窗口（过去 windowDays 天；含今日）。 */
  window(now: number, windowDays: number): Map<string, UsageWindowRow> {
    const startDay = dayKey(now - windowDays * DAY_MS)
    const out = new Map<string, { calls: number; sessions: Set<string> }>()
    for (const [day, tools] of Object.entries(this.days)) {
      if (day < startDay) continue
      for (const [tool, row] of Object.entries(tools)) {
        const cur = out.get(tool) ?? { calls: 0, sessions: new Set<string>() }
        cur.calls += row.calls
        for (const s of row.sessions) cur.sessions.add(s)
        out.set(tool, cur)
      }
    }
    const result = new Map<string, UsageWindowRow>()
    for (const [tool, row] of out)
      result.set(tool, { calls: row.calls, sessions: row.sessions.size })
    return result
  }

  /** 评估自动拉取候选（纯计算，不修改 profile）。 */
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
    const win = this.window(now, cfg.workspace.autoPull.windowDays)
    const cands = [...win.entries()]
      .filter(
        ([name, u]) =>
          u.calls >= cfg.workspace.autoPull.minCalls &&
          u.sessions >= cfg.workspace.autoPull.minSessions &&
          eligibilityForAutoPull(name, view, prof, pool, cfg, now).eligible,
      )
      .sort(
        (a, b) => b[1].calls - a[1].calls || b[1].sessions - a[1].sessions || cmpStr(a[0], b[0]),
      )
      .slice(0, 32)
    const existing = new Set(prof.suggestions.map((s) => s.tool))
    const suggestions = cands
      .filter(([name]) => !existing.has(name))
      .map(([tool, u]) => ({ tool, calls: u.calls, sessions: u.sessions }))
    if (mode === 'suggest') return { suggestions, promote: null }
    // auto：每周限频 + maxPinnedTools 限制；每次只提升一个
    let promote: string | null = null
    if (
      this.promotions7d(hashKey(prof.key), now) < cfg.workspace.autoPull.maxPerWeek &&
      prof.pinned.length < cfg.workspace.maxPinnedTools
    ) {
      const candidates = [
        ...cands
          .filter(([name]) => !prof.pinned.some((p) => p.tool === name))
          .map(([name]) => name),
        ...suggestions.map((s) => s.tool),
      ]
      promote =
        candidates.find((n) => eligibilityForAutoPull(n, view, prof, pool, cfg, now).eligible) ??
        null
    }
    return { suggestions: [], promote }
  }

  promotions7d(keyHash: string, now: number): number {
    const cutoff = dayKey(now - 7 * DAY_MS)
    return this.promotions.filter((p) => p.workspaceKeyHash === keyHash && p.day >= cutoff).length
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
    const suppressed = dedupe([
      ...prof.suppressed.map((s) => s.tool).filter((t) => t !== tool),
      tool,
    ]).map((t) =>
      t === tool
        ? { tool, until: next.until, strikes: next.strikes }
        : prof.suppressed.find((s) => s.tool === t)!,
    )
    return {
      ...prof,
      suggestions: prof.suggestions.filter((s) => s.tool !== tool),
      suppressed,
      revision: prof.revision + 1,
      updatedAt: now,
    }
  }

  /** best-effort 落盘（不影响策略返回；失败静默）。 */
  flush(now: number): Promise<void> {
    if (!this.dirty) return Promise.resolve()
    this.dirty = false
    const cutoff = dayKey(now - 30 * DAY_MS)
    for (const day of Object.keys(this.days)) if (day < cutoff) delete this.days[day]
    const data = JSON.stringify({ schemaVersion: 1, days: this.days, promotions: this.promotions })
    this.saveChain = this.saveChain.then(async () => {
      try {
        const dir = this.dataDir()
        await fs.mkdir(dir, { recursive: true })
        const tmp = join(dir, `.usage.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`)
        await fs.writeFile(tmp, data, 'utf8')
        await fs.rename(tmp, join(dir, USAGE_FILE))
      } catch {
        // best-effort：失败无副作用
      }
    })
    return this.saveChain
  }
}
