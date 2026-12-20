import type {
  AuditEvent,
  AvailabilityReason,
  ToolAvailability,
  ToolManifest,
} from '../contracts.js'
import type { Config } from '../config.js'
import { defDigest, estimateToolTokens } from '../cache/fingerprint.js'
import { sha256Hex } from '../cache/sha256.js'
import type { ManifestStatus, PoolSnapshot, ToolRecord } from '../model/types.js'
import { canonicalize } from '../util/canonical.js'
import { cmpStr, dedupe } from '../util/text.js'

const TOOL_NAME_RE = /^[a-z][a-z0-9_.-]{0,63}$/
const KEYWORD_RE = /^[\p{L}\p{N}_-]+$/u
const REASON_CODES: readonly AvailabilityReason[] = [
  'PLUGIN_DISABLED',
  'SETUP_REQUIRED',
  'ENV_MISSING',
  'PERMISSION_DENIED',
  'SERVICE_DOWN',
  'WORKSPACE_SCOPE',
  'FILE_CONTEXT',
  'RATE_LIMITED',
  'UNKNOWN',
]
const MANIFEST_KEYS = ['schemaVersion', 'plugin', 'tool', 'tags', 'keywords', 'hints']
const HINT_KEYS = ['baseCandidate', 'autoUnlock', 'unlockPolicy']
const AVAIL_KEYS = ['toolName', 'available', 'reasonCode', 'reasonText', 'revision', 'checkedAt']

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function hasForbiddenKey(v: unknown): boolean {
  if (!isRecord(v)) return false
  return Object.keys(v).some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')
}

export interface ManifestResult {
  ok: boolean
  code?: 'GW-E-101' | 'GW-E-102' | 'GW-E-103'
  reason?: string
  manifest?: ToolManifest
  /** 非阻断告警（如 B-04 冲突、非法 keyword 丢弃）。 */
  warnings: string[]
}

export function normalizeKeyword(raw: string): string | null {
  const s = raw.normalize('NFKC').trim().toLowerCase()
  if (s.length < 2 || s.length > 24 || !KEYWORD_RE.test(s)) return null
  return s
}

/** 独立校验函数：白名单复制、4 KB 上限、keywords 规则（04 §2）。 */
export function validateManifest(input: unknown): ManifestResult {
  const warnings: string[] = []
  if (!isRecord(input)) return { ok: false, code: 'GW-E-101', reason: 'not-object', warnings }
  if (hasForbiddenKey(input) || canonicalize(input).length > 4096) {
    return { ok: false, code: 'GW-E-102', reason: 'too-large', warnings }
  }
  for (const key of Object.keys(input)) {
    if (!MANIFEST_KEYS.includes(key))
      return { ok: false, code: 'GW-E-101', reason: `unknown:${key}`, warnings }
  }
  if (input.schemaVersion !== 1)
    return { ok: false, code: 'GW-E-103', reason: 'schemaVersion', warnings }
  const plugin = input.plugin
  if (
    !isRecord(plugin) ||
    typeof plugin.id !== 'string' ||
    !plugin.id ||
    plugin.id.length > 64 ||
    typeof plugin.version !== 'string' ||
    !plugin.version ||
    plugin.version.length > 32
  ) {
    return { ok: false, code: 'GW-E-101', reason: 'plugin', warnings }
  }
  if (Object.keys(plugin).some((k) => k !== 'id' && k !== 'version')) {
    return { ok: false, code: 'GW-E-101', reason: 'plugin.fields', warnings }
  }
  const tool = input.tool
  if (
    !isRecord(tool) ||
    typeof tool.name !== 'string' ||
    !TOOL_NAME_RE.test(tool.name) ||
    Object.keys(tool).some((k) => k !== 'name')
  ) {
    return { ok: false, code: 'GW-E-101', reason: 'tool.name', warnings }
  }
  if (!Array.isArray(input.tags)) return { ok: false, code: 'GW-E-101', reason: 'tags', warnings }
  const tags = dedupe(
    input.tags.filter((t): t is string => typeof t === 'string' && t.length > 0 && t.length <= 32),
  ).slice(0, 5)
  if (tags.length === 0) return { ok: false, code: 'GW-E-101', reason: 'tags.empty', warnings }
  if (tags.length < input.tags.length) warnings.push('TAGS_TRUNCATED')

  let keywords: string[] | undefined
  if (input.keywords !== undefined) {
    if (!Array.isArray(input.keywords))
      return { ok: false, code: 'GW-E-101', reason: 'keywords', warnings }
    const out: string[] = []
    for (const raw of input.keywords) {
      if (typeof raw !== 'string') {
        warnings.push('KEYWORD_DROPPED')
        continue
      }
      const norm = normalizeKeyword(raw)
      if (!norm) {
        warnings.push('KEYWORD_DROPPED')
        continue
      }
      out.push(norm)
    }
    const deduped = dedupe(out).slice(0, 8)
    if (deduped.length > 0) keywords = deduped
  }

  const manifest: ToolManifest = {
    schemaVersion: 1,
    plugin: { id: plugin.id, version: plugin.version },
    tool: { name: tool.name },
    tags,
  }
  if (keywords) manifest.keywords = keywords

  if (input.hints !== undefined) {
    if (!isRecord(input.hints)) return { ok: false, code: 'GW-E-101', reason: 'hints', warnings }
    for (const key of Object.keys(input.hints)) {
      if (!HINT_KEYS.includes(key))
        return { ok: false, code: 'GW-E-101', reason: `hints.${key}`, warnings }
    }
    const h = input.hints
    const hints: NonNullable<ToolManifest['hints']> = {}
    if (h.baseCandidate !== undefined) {
      if (typeof h.baseCandidate !== 'boolean')
        return { ok: false, code: 'GW-E-101', reason: 'hints.baseCandidate', warnings }
      hints.baseCandidate = h.baseCandidate
    }
    if (h.autoUnlock !== undefined) {
      if (typeof h.autoUnlock !== 'boolean')
        return { ok: false, code: 'GW-E-101', reason: 'hints.autoUnlock', warnings }
      hints.autoUnlock = h.autoUnlock
    }
    if (h.unlockPolicy !== undefined) {
      if (h.unlockPolicy !== 'auto' && h.unlockPolicy !== 'manual') {
        return { ok: false, code: 'GW-E-101', reason: 'hints.unlockPolicy', warnings }
      }
      hints.unlockPolicy = h.unlockPolicy
    }
    if (hints.baseCandidate && hints.unlockPolicy === 'manual') {
      hints.baseCandidate = false // B-04：矛盾声明时 baseCandidate 失效
      warnings.push('MANIFEST_HINT_CONFLICT')
    }
    if (Object.keys(hints).length > 0) manifest.hints = hints
  }

  return { ok: true, manifest, warnings }
}

export interface AvailabilityResult {
  ok: boolean
  code?: 'GW-E-101'
  report?: ToolAvailability
}

export function validateAvailability(input: unknown): AvailabilityResult {
  if (!isRecord(input)) return { ok: false, code: 'GW-E-101' }
  for (const key of Object.keys(input))
    if (!AVAIL_KEYS.includes(key)) return { ok: false, code: 'GW-E-101' }
  const { toolName, available, revision, checkedAt } = input
  if (typeof toolName !== 'string' || !TOOL_NAME_RE.test(toolName))
    return { ok: false, code: 'GW-E-101' }
  if (typeof available !== 'boolean') return { ok: false, code: 'GW-E-101' }
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1)
    return { ok: false, code: 'GW-E-101' }
  if (typeof checkedAt !== 'string' || checkedAt.length > 40) return { ok: false, code: 'GW-E-101' }
  let reasonCode: AvailabilityReason | undefined
  if (input.reasonCode !== undefined) {
    reasonCode = REASON_CODES.includes(input.reasonCode as AvailabilityReason)
      ? (input.reasonCode as AvailabilityReason)
      : 'UNKNOWN'
  }
  let reasonText: string | undefined
  if (typeof input.reasonText === 'string') {
    // eslint-disable-next-line no-control-regex
    reasonText = input.reasonText.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120)
  }
  const report: ToolAvailability = { toolName, available, revision, checkedAt }
  if (reasonCode) report.reasonCode = reasonCode
  if (reasonText) report.reasonText = reasonText
  return { ok: true, report }
}

export interface HostToolDef {
  name: string
  description?: string
  parameters?: unknown
  tags?: string[]
  pluginId?: string | null
}

export interface PoolOptions {
  now: () => number
  onAudit?: (event: Omit<AuditEvent, 'ts'>) => void
}

interface PendingEntry {
  manifest: ToolManifest
  ts: number
}

const PENDING_TTL_MS = 60_000

/** 关键词并集：nameTokens → manifest.keywords → config.toolKeywords（上限 32）。 */
export function buildKeywords(name: string, manifest: ToolManifest | null, cfg: Config): string[] {
  const nameTokens = name
    .split(/[_.-]/)
    .map((t) => t.toLowerCase())
    .filter((t) => t.length >= 2)
  const fromManifest = manifest?.keywords ?? []
  const fromConfig = cfg.toolKeywords[name] ?? []
  return dedupe([...nameTokens, ...fromManifest, ...fromConfig]).slice(0, 32)
}

/**
 * 工具池：宿主定义 + 插件声明 + 可用性上报 → 不可变快照。
 * 不调用任何宿主修改 API；重建失败保留旧快照（由调用方捕获）。
 */
export class PoolRegistry {
  private readonly opts: PoolOptions
  private cfg: Config
  private records = new Map<string, ToolRecord>()
  private pending = new Map<string, PendingEntry>()
  private highWater = new Map<string, number>()
  private overflow = 0
  private version = 0
  private snapshot: PoolSnapshot
  private lastDefs: HostToolDef[] = []

  constructor(cfg: Config, opts: PoolOptions) {
    this.cfg = cfg
    this.opts = opts
    this.snapshot = this.buildSnapshot(0)
  }

  setConfig(cfg: Config): void {
    this.cfg = cfg
    for (const rec of this.records.values()) this.rebindKeywords(rec)
    this.refresh()
  }

  current(): PoolSnapshot {
    return this.snapshot
  }

  /** 由宿主工具定义重建池（同步、纯计算；异常由调用方兜底）。 */
  rebuild(defs: readonly HostToolDef[]): PoolSnapshot {
    const now = this.opts.now()
    this.lastDefs = defs.map((d) => ({ ...d }))
    const seen = new Set<string>()
    let order = 0
    let overflow = 0
    for (const def of defs) {
      if (typeof def?.name !== 'string' || !TOOL_NAME_RE.test(def.name)) continue
      if (seen.has(def.name)) continue
      seen.add(def.name)
      const existing = this.records.get(def.name)
      if (!existing && this.records.size >= this.cfg.maxPoolTools) {
        overflow += 1
        continue
      }
      if (existing) {
        existing.registered = true
        existing.lastSeenAt = now
        const desc = typeof def.description === 'string' ? def.description : ''
        const params = def.parameters ?? {}
        const tags = Array.isArray(def.tags)
          ? def.tags.filter((t): t is string => typeof t === 'string')
          : []
        const digest = defDigest({
          name: def.name,
          description: desc,
          parameters: params,
          keywords: existing.keywords,
        })
        if (digest !== existing.defDigest) {
          existing.tokens = null
          this.replaceRecord(existing, { description: desc, parameters: params, defDigest: digest })
        }
        if (tags.length > 0) this.replaceRecord(existing, { tags })
      } else {
        let manifest: ToolManifest | null = null
        let status: ManifestStatus = 'unmanaged'
        const pend = this.pending.get(def.name)
        if (pend && now - pend.ts <= PENDING_TTL_MS) {
          manifest = pend.manifest
          status = 'managed'
          this.pending.delete(def.name)
        } else if (pend) {
          this.expirePending(def.name)
        }
        const desc = typeof def.description === 'string' ? def.description : ''
        const params = def.parameters ?? {}
        const keywords = buildKeywords(def.name, manifest, this.cfg)
        const rec: ToolRecord = {
          name: def.name,
          source: 'tool',
          description: desc,
          parameters: params,
          pluginId: manifest?.plugin.id ?? (typeof def.pluginId === 'string' ? def.pluginId : null),
          registered: true,
          manifest,
          manifestStatus: status,
          availability: null,
          registrationOrder: order++,
          keywords,
          defDigest: defDigest({ name: def.name, description: desc, parameters: params, keywords }),
          tags: manifest?.tags ?? [],
          tokens: null,
          firstSeenAt: now,
          lastSeenAt: now,
        }
        this.records.set(def.name, rec)
      }
    }
    for (const [name, rec] of this.records) {
      if (!seen.has(name)) {
        rec.registered = false
        this.records.delete(name)
      }
    }
    this.overflow = overflow
    return this.refresh()
  }

  /** 声明（可早于注册）；返回幂等撤销函数。 */
  declare(manifestInput: unknown): () => void {
    const res = validateManifest(manifestInput)
    if (!res.ok || !res.manifest) {
      this.opts.onAudit?.({
        kind: 'manifest_rejected',
        actor: 'system',
        reasonCode: res.code ?? 'GW-E-101',
        detail: { reason: res.reason ?? 'invalid' },
      })
      return () => {}
    }
    const manifest = res.manifest
    const name = manifest.tool.name
    const now = this.opts.now()
    const rec = this.records.get(name)
    let disposed = false
    if (rec && rec.registered) {
      this.replaceRecord(rec, {
        manifest,
        manifestStatus: 'managed',
        pluginId: manifest.plugin.id,
        tags: manifest.tags,
        keywords: buildKeywords(name, manifest, this.cfg),
      })
      rec.defDigest = defDigest({
        name,
        description: rec.description,
        parameters: rec.parameters,
        keywords: rec.keywords,
      })
      rec.tokens = null
      this.refresh()
    } else {
      this.pending.set(name, { manifest, ts: now })
    }
    // 统一幂等撤销：挂起中 → 删除挂起；已绑定（含挂起后注册绑定）→ 撤销回未纳管（同工具重新声明时旧 disposer 失效）
    return () => {
      if (disposed) return
      disposed = true
      const pend = this.pending.get(name)
      if (pend && pend.manifest === manifest) {
        this.pending.delete(name)
        return
      }
      const cur = this.records.get(name)
      if (!cur || cur.manifest !== manifest) return
      this.replaceRecord(cur, {
        manifest: null,
        manifestStatus: 'unmanaged',
        pluginId: null,
        tags: [],
        keywords: buildKeywords(name, null, this.cfg),
      })
      cur.defDigest = defDigest({
        name,
        description: cur.description,
        parameters: cur.parameters,
        keywords: cur.keywords,
      })
      cur.tokens = null
      this.refresh()
    }
  }

  /** 上报单工具可用性（按 plugin.id 维度高水位判定 revision）。 */
  reportAvailability(input: unknown): () => void {
    const res = validateAvailability(input)
    if (!res.ok || !res.report) {
      this.opts.onAudit?.({
        kind: 'manifest_rejected',
        actor: 'system',
        reasonCode: 'GW-E-101',
        detail: { target: 'availability' },
      })
      return () => {}
    }
    const report = res.report
    const rec = this.records.get(report.toolName)
    const bucket = rec?.manifest?.plugin.id ?? `tool:${report.toolName}`
    const high = this.highWater.get(bucket) ?? 0
    if (report.revision <= high) {
      this.opts.onAudit?.({
        kind: 'availability_stale',
        actor: 'system',
        tool: report.toolName,
        reasonCode: 'GW-E-105',
        detail: { revision: report.revision },
      })
      return () => {}
    }
    this.highWater.set(bucket, report.revision)
    let disposed = false
    const prev = rec?.availability ?? null
    if (rec) {
      rec.availability = {
        available: report.available,
        revision: report.revision,
        ...(report.reasonCode ? { reasonCode: report.reasonCode } : {}),
      }
      this.refresh()
    }
    return () => {
      if (disposed) return
      disposed = true
      const cur = this.records.get(report.toolName)
      if (!cur || cur.availability?.revision !== report.revision) return
      cur.availability = prev
      this.refresh()
    }
  }

  reportAvailabilityBatch(reports: unknown[]): () => void {
    const disposers: Array<() => void> = []
    for (const r of Array.isArray(reports) ? reports : [])
      disposers.push(this.reportAvailability(r))
    return () => {
      for (const d of disposers) d()
    }
  }

  /** 清理超时挂起声明（A2：60 s TTL）。 */
  sweepPending(): number {
    const now = this.opts.now()
    let removed = 0
    for (const [name, entry] of this.pending) {
      if (now - entry.ts > PENDING_TTL_MS) {
        this.expirePending(name)
        removed += 1
      }
    }
    return removed
  }

  private expirePending(name: string): void {
    if (!this.pending.has(name)) return
    this.pending.delete(name)
    this.opts.onAudit?.({
      kind: 'manifest_rejected',
      actor: 'system',
      tool: name,
      reasonCode: 'GW-E-104',
      detail: { reason: 'pending-timeout' },
    })
  }

  /** 测试/内部：当前是否有挂起声明。 */
  pendingCount(): number {
    return this.pending.size
  }

  private rebindKeywords(rec: ToolRecord): void {
    const kw = buildKeywords(rec.name, rec.manifest, this.cfg)
    const digest = defDigest({
      name: rec.name,
      description: rec.description,
      parameters: rec.parameters,
      keywords: kw,
    })
    const changed = digest !== rec.defDigest
    this.replaceRecord(rec, { keywords: kw, defDigest: digest })
    if (changed) rec.tokens = null
  }

  private replaceRecord(
    rec: ToolRecord,
    patch: Partial<Omit<ToolRecord, 'name' | 'registrationOrder' | 'firstSeenAt'>>,
  ): void {
    Object.assign(rec, patch)
  }

  private refresh(): PoolSnapshot {
    for (const rec of this.records.values()) {
      if (rec.tokens === null) rec.tokens = estimateToolTokens(rec)
    }
    const next = this.buildSnapshot(this.version + 1)
    if (next.signature !== this.snapshot.signature) {
      this.version += 1
      this.snapshot = { ...next, version: this.version }
    }
    return this.snapshot
  }

  private buildSnapshot(version: number): PoolSnapshot {
    const ordered = [...this.records.values()].sort(
      (a, b) => a.registrationOrder - b.registrationOrder || cmpStr(a.name, b.name),
    )
    const names = ordered.map((r) => r.name)
    const byName = new Map<string, ToolRecord>(ordered.map((r) => [r.name, r]))
    const available = ordered.filter((r) => r.availability === null || r.availability.available)
    const availableNames = new Set(available.map((r) => r.name))
    let managed = 0
    let unmanaged = 0
    for (const r of this.records.values()) {
      if (r.manifestStatus === 'managed') managed += 1
      else unmanaged += 1
    }
    const sigBody = ordered
      .map(
        (r) =>
          `${r.name}|${r.defDigest}|${r.manifestStatus}|${r.pluginId ?? ''}|${r.availability ? `${r.availability.available}:${r.availability.reasonCode ?? ''}:${r.availability.revision}` : '-'}|${r.keywords.join(',')}`,
      )
      .join('\n')
    const signature = sha256Hex(`tg1:pool\0${sigBody}`).slice(0, 32)
    const totalTokens = ordered.reduce((sum, r) => sum + (r.tokens ?? 0), 0)
    return Object.freeze({
      version,
      builtAt: this.opts.now(),
      signature,
      byName,
      names: Object.freeze(names) as readonly string[],
      baseOrder: Object.freeze(names) as readonly string[],
      all: Object.freeze(ordered) as readonly ToolRecord[],
      available: Object.freeze(available) as readonly ToolRecord[],
      availableNames,
      totalTokens,
      managedCount: managed,
      unmanagedCount: unmanaged,
      pendingCount: this.pending.size,
      overflow: this.overflow,
    })
  }
}

export type { PoolSnapshot }
