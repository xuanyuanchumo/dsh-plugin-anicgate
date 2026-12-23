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
import { TOOL_NAME_RE, toolNameTokens } from '../shared/tool-name.js'
import { deriveDescriptionKeywords, deriveUnmanagedTags } from './derive.js'

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/
const TAG_RE = /^[a-z][a-z0-9-]{0,31}$/
const KEYWORD_RE = /^[\p{L}\p{N}_-]+$/u
const UNATTRIBUTED_AVAIL_TTL_MS = 500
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
  let serializedLength = 0
  try {
    serializedLength = canonicalize(input).length
  } catch {
    return { ok: false, code: 'GW-E-102', reason: 'unserializable', warnings }
  }
  if (hasForbiddenKey(input) || serializedLength > 4096) {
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
    !PLUGIN_ID_RE.test(plugin.id) ||
    typeof plugin.version !== 'string' ||
    !plugin.version ||
    plugin.version.length > 32 ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f]/.test(plugin.version)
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
  // 受控词表格式：^[a-z][a-z0-9-]{0,31}$；非法/超量标签丢弃并告警，全部非法才拒绝声明
  const validTags = input.tags.filter((t): t is string => typeof t === 'string' && TAG_RE.test(t))
  if (validTags.length < input.tags.length) warnings.push('TAGS_DROPPED')
  const tags = dedupe(validTags).slice(0, 5)
  if (tags.length === 0) return { ok: false, code: 'GW-E-101', reason: 'tags.empty', warnings }
  if (tags.length < validTags.length) warnings.push('TAGS_TRUNCATED')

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
  /** v1.18：宿主 ToolDefinition 显式声明的 pluginId（用于覆盖优先级判断，不写入池记录）。 */
  explicitPluginId?: string | null
  /** v1.8：ToolDefinition.guidance 解析后的文本（不可读为 null）。 */
  guidance?: string | null
  /** v1.8：宿主声明了 guidance 但 text 无法读取（仅观测指标）。 */
  guidanceUnreadable?: boolean
  /** v1.8：ToolDefinition.deferLoading === true（仅观测，不改变策略）。 */
  deferLoading?: boolean
  /** v1.24：宿主官方插件来源（由插件目录/采集提示动态注入；不维护静态工具名表）。 */
  official?: boolean
}

export interface PoolOptions {
  now: () => number
  onAudit?: (event: Omit<AuditEvent, 'ts'>) => void
}

interface PendingEntry {
  manifest: ToolManifest
  ts: number
}

interface PendingAvailability {
  report: NonNullable<ToolRecord['availability']>
  at: number
  /** 是否已归属到已声明插件（未归属上报仅缓冲 500ms，等待紧邻的 declare） */
  attributed: boolean
  pluginId: string | null
}

const PENDING_TTL_MS = 60_000

function sanitizeHostTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  return dedupe(tags.filter((t): t is string => typeof t === 'string' && TAG_RE.test(t))).slice(
    0,
    8,
  )
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/** 关键词并集：nameTokens → (manifest.keywords 或未纳管推断词) → config.toolKeywords（上限 32）。 */
export function buildKeywords(
  name: string,
  manifest: ToolManifest | null,
  cfg: Config,
  derived?: readonly string[],
): string[] {
  const nameTokens = toolNameTokens(name).filter((t) => t.length >= 2)
  const fromManifest = manifest?.keywords ?? []
  const fromDerived = manifest ? [] : (derived ?? [])
  const fromConfig = cfg.toolKeywords[name] ?? []
  return dedupe([...nameTokens, ...fromManifest, ...fromDerived, ...fromConfig]).slice(0, 32)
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
  private pendingAvailability = new Map<string, PendingAvailability>()
  private hostTags = new Map<string, string[]>()
  private pluginVersions = new Map<string, string>()
  private highWater = new Map<string, number>()
  private overflow = 0
  private overflowNames: string[] = []
  /** v1.20：网关自身注册的内部工具名（始终常驻，不占 maxBaseTools 配额）。 */
  private internalNames = new Set<string>()
  /** v1.24：宿主官方插件 id 集合（来自动态插件目录；驱动官方核心自动注入）。 */
  private officialPlugins = new Set<string>()
  /** v1.20：未纳管工具动态元数据缓存（按 同义词表 + 名称 + 描述 + 宿主标签）。 */
  private derivedCache = new Map<string, { key: string; tags: string[]; keywords: string[] }>()
  private synonymsKey = ''
  private version = 0
  private snapshot: PoolSnapshot
  private lastDefs: HostToolDef[] = []

  constructor(cfg: Config, opts: PoolOptions) {
    this.cfg = cfg
    this.opts = opts
    this.synonymsKey = JSON.stringify(cfg.synonyms)
    this.snapshot = this.buildSnapshot(0)
  }

  setConfig(cfg: Config): void {
    const poolCapChanged = cfg.maxPoolTools !== this.cfg.maxPoolTools
    const synonymsChanged = JSON.stringify(cfg.synonyms) !== this.synonymsKey
    this.cfg = cfg
    this.synonymsKey = JSON.stringify(cfg.synonyms)
    if (synonymsChanged) this.derivedCache.clear()
    if (poolCapChanged && this.lastDefs.length > 0) {
      // v1.8：上限热更新后按最近一次宿主定义重建，使溢出的工具立即入池/出池
      this.rebuild(this.lastDefs)
      return
    }
    for (const rec of this.records.values()) this.rebindKeywords(rec)
    this.refresh()
  }

  /** v1.20：同步网关内部工具名集合（状态/发现工具注册或注销后调用）。 */
  setInternalTools(names: readonly string[]): void {
    const next = new Set(
      names.filter((n): n is string => typeof n === 'string' && TOOL_NAME_RE.test(n)),
    )
    if (next.size === this.internalNames.size && [...next].every((n) => this.internalNames.has(n)))
      return
    this.internalNames = next
    this.refresh()
  }

  /** v1.24：更新宿主官方插件 id 集合；变化时按最近定义重建，使官方标记立即反映到池快照。 */
  setOfficialPlugins(pluginIds: Iterable<string>): void {
    const next = new Set<string>()
    for (const id of pluginIds) {
      if (typeof id === 'string' && id.trim().length > 0) next.add(id.trim())
    }
    if (
      next.size === this.officialPlugins.size &&
      [...next].every((id) => this.officialPlugins.has(id))
    )
      return
    this.officialPlugins = next
    if (this.lastDefs.length > 0) {
      this.rebuild(this.lastDefs)
      return
    }
    for (const rec of this.records.values()) {
      const official = rec.pluginId ? next.has(rec.pluginId) : false
      if (rec.official !== official) this.replaceRecord(rec, { official })
    }
    this.refresh()
  }

  private isOfficialTool(def: HostToolDef, pluginId: string | null): boolean {
    if (def.official === true) return true
    return pluginId !== null && this.officialPlugins.has(pluginId)
  }

  /** 未纳管工具动态元数据（带缓存；仅依赖名称/描述/宿主标签/同义词表）。 */
  private derivedFor(
    name: string,
    description: string,
    hostTags: readonly string[],
  ): { tags: string[]; keywords: string[] } {
    const desc = description.slice(0, 4000)
    const key = `${this.synonymsKey}\u0000${hostTags.join(',')}\u0000${desc}`
    const hit = this.derivedCache.get(name)
    if (hit && hit.key === key) return hit
    const tags = deriveUnmanagedTags(name, desc, hostTags, this.cfg)
    const keywords = deriveDescriptionKeywords(name, desc)
    const value = { key, tags, keywords }
    this.derivedCache.set(name, value)
    return value
  }

  current(): PoolSnapshot {
    return this.snapshot
  }

  /** 由宿主工具定义重建池（同步、纯计算；异常由调用方兜底）。 */
  rebuild(defs: readonly HostToolDef[]): PoolSnapshot {
    this.lastDefs = [...defs]
    const now = this.opts.now()
    // v1.9：新记录从现有最大登记序 +1 递增，保留既有顺序（修复增量 rebuild 把新工具插回 0 导致池序抖动）
    let nextOrder = 0
    for (const rec of this.records.values())
      nextOrder = Math.max(nextOrder, rec.registrationOrder + 1)
    // v1.11：先确定本轮有效定义集合并剔除陈旧记录，再新增记录；
    // 否则旧记录仍占用容量，整批工具替换（旧工具消失、新工具出现）会被误判溢出而丢光新工具。
    const validOrder: string[] = []
    const validNames = new Set<string>()
    for (const def of defs) {
      if (typeof def?.name !== 'string' || !TOOL_NAME_RE.test(def.name)) continue
      if (validNames.has(def.name)) continue
      validNames.add(def.name)
      validOrder.push(def.name)
    }
    for (const [name, rec] of this.records) {
      if (!validNames.has(name)) {
        rec.registered = false
        this.records.delete(name)
        this.hostTags.delete(name)
        this.derivedCache.delete(name)
      }
    }
    // v1.12：保留既有登记序记录，按 maxPoolTools 统一裁剪（热调低上限时立即淘汰多余记录），
    // 剩余有效定义按宿主顺序补入；未保留者全部计入 overflow，保证 pool 尺寸严格 ≤ maxPoolTools。
    const existingOrdered = [...this.records.values()].sort(
      (a, b) => a.registrationOrder - b.registrationOrder,
    )
    const existingNames = new Set(existingOrdered.map((r) => r.name))
    const candidateNames = [
      ...existingOrdered.map((r) => r.name),
      ...validOrder.filter((n) => !existingNames.has(n)),
    ]
    const keepNames = new Set(candidateNames.slice(0, Math.max(0, this.cfg.maxPoolTools)))
    for (const rec of existingOrdered) {
      if (keepNames.has(rec.name)) continue
      rec.registered = false
      this.records.delete(rec.name)
      this.hostTags.delete(rec.name)
      this.derivedCache.delete(rec.name)
      this.pendingAvailability.delete(rec.name)
    }
    const overflowNames = candidateNames.slice(keepNames.size)
    const seen = new Set<string>()
    for (const def of defs) {
      if (typeof def?.name !== 'string' || !TOOL_NAME_RE.test(def.name)) continue
      if (!keepNames.has(def.name) || seen.has(def.name)) continue
      seen.add(def.name)
      const existing = this.records.get(def.name)
      const hostTags = sanitizeHostTags(def.tags)
      this.hostTags.set(def.name, hostTags)
      const guidance =
        typeof def.guidance === 'string' && def.guidance.length > 0 ? def.guidance : null
      const deferLoading = def.deferLoading === true
      if (existing) {
        existing.registered = true
        existing.lastSeenAt = now
        // v1.17：重建时同步推断归属（已纳管记录以 manifest 为准，不覆盖声明归属）。
        if (existing.manifestStatus !== 'managed') {
          const inferred =
            typeof def.pluginId === 'string' && def.pluginId.length > 0 ? def.pluginId : null
          if (existing.pluginId !== inferred) this.replaceRecord(existing, { pluginId: inferred })
        }
        const desc = typeof def.description === 'string' ? def.description : ''
        const params = def.parameters ?? {}
        const derived = this.derivedFor(def.name, desc, hostTags)
        // v1.11：按当前配置重算关键词（即使本次 rebuild 同时伴随 maxPoolTools 热变更）
        const keywords = buildKeywords(
          def.name,
          existing.manifest,
          this.cfg,
          existing.manifestStatus === 'managed' ? [] : derived.keywords,
        )
        const digest = defDigest({
          name: def.name,
          description: desc,
          parameters: params,
          keywords,
          guidance,
          deferLoading,
        })
        if (digest !== existing.defDigest) {
          existing.tokens = null
          this.replaceRecord(existing, {
            description: desc,
            parameters: params,
            keywords,
            guidance,
            deferLoading,
            defDigest: digest,
          })
        }
        // 已纳管工具的标签以 manifest 为准（宿主标签不得覆盖声明标签）；
        // v1.20：未纳管工具同步「宿主标签 ∪ 同义词语义推断标签」（每次重建保持幂等）。
        const official = this.isOfficialTool(def, existing.pluginId)
        if (existing.official !== official) this.replaceRecord(existing, { official })
        if (existing.manifestStatus === 'managed') {
          if (existing.manifest && !sameStrings(existing.tags, existing.manifest.tags))
            this.replaceRecord(existing, { tags: [...existing.manifest.tags] })
        } else if (!sameStrings(existing.tags, derived.tags)) {
          this.replaceRecord(existing, { tags: [...derived.tags] })
        }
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
          this.pendingAvailability.delete(def.name)
        }
        const desc = typeof def.description === 'string' ? def.description : ''
        const params = def.parameters ?? {}
        const derived = this.derivedFor(def.name, desc, hostTags)
        const keywords = buildKeywords(
          def.name,
          manifest,
          this.cfg,
          status === 'managed' ? [] : derived.keywords,
        )
        const recPluginId =
          manifest?.plugin.id ?? (typeof def.pluginId === 'string' ? def.pluginId : null)
        const rec: ToolRecord = {
          name: def.name,
          source: 'tool',
          description: desc,
          parameters: params,
          guidance,
          deferLoading,
          pluginId: recPluginId,
          official: this.isOfficialTool(def, recPluginId),
          registered: true,
          manifest,
          manifestStatus: status,
          availability: null,
          registrationOrder: nextOrder++,
          keywords,
          defDigest: defDigest({
            name: def.name,
            description: desc,
            parameters: params,
            keywords,
            guidance,
            deferLoading,
          }),
          tags: manifest ? [...manifest.tags] : [...derived.tags],
          tokens: null,
          firstSeenAt: now,
          lastSeenAt: now,
        }
        const buffered = this.pendingAvailability.get(def.name)
        if (buffered) {
          const expired =
            !manifest || (!buffered.attributed && now - buffered.at > UNATTRIBUTED_AVAIL_TTL_MS)
          this.pendingAvailability.delete(def.name)
          if (!expired) {
            rec.availability = {
              available: buffered.report.available,
              revision: buffered.report.revision,
              ...(buffered.report.reasonCode ? { reasonCode: buffered.report.reasonCode } : {}),
            }
          }
        }
        this.records.set(def.name, rec)
      }
    }
    this.overflow = overflowNames.length
    this.overflowNames = overflowNames.sort(cmpStr)
    const snapNow = this.opts.now()
    for (const [name, pendingAvail] of this.pendingAvailability) {
      if (
        !pendingAvail.attributed &&
        snapNow - pendingAvail.at > UNATTRIBUTED_AVAIL_TTL_MS &&
        !seen.has(name)
      )
        this.pendingAvailability.delete(name)
    }
    // v1.10：回收已无归属对象（记录/挂起声明/可用性缓冲）的 tool:* 高水位键，防止长期运行无界增长
    for (const key of this.highWater.keys()) {
      if (!key.startsWith('tool:')) continue
      const name = key.slice(5)
      if (!this.records.has(name) && !this.pending.has(name) && !this.pendingAvailability.has(name))
        this.highWater.delete(key)
    }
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
    const pluginId = manifest.plugin.id
    const now = this.opts.now()
    // 协议闭环（插件端 03 §2.3）：同一 plugin.id 声明新 plugin.version → 重置高水位并作废旧可用性
    const prevVersion = this.pluginVersions.get(pluginId)
    if (prevVersion !== undefined && prevVersion !== manifest.plugin.version) {
      this.highWater.delete(pluginId)
      for (const [key, pending] of this.pendingAvailability) {
        if (pending.pluginId === pluginId) this.pendingAvailability.delete(key)
      }
      for (const r of this.records.values()) {
        if (r.manifest?.plugin.id === pluginId && r.availability !== null)
          this.replaceRecord(r, { availability: null })
      }
    }
    this.pluginVersions.set(pluginId, manifest.plugin.version)
    const rec = this.records.get(name)
    let disposed = false
    if (rec && rec.registered) {
      const oldPlugin = rec.manifest?.plugin.id
      // v1.11：工具归属切到新插件（含从 unmanaged 纳管）时，旧归属下的可用性上报不再可信，清零后由新插件重新申报
      const ownerChanged = oldPlugin !== pluginId
      this.replaceRecord(rec, {
        manifest,
        manifestStatus: 'managed',
        pluginId,
        tags: [...manifest.tags],
        keywords: buildKeywords(name, manifest, this.cfg),
        ...(ownerChanged ? { availability: null } : {}),
      })
      rec.defDigest = defDigest({
        name,
        description: rec.description,
        parameters: rec.parameters,
        keywords: rec.keywords,
        guidance: rec.guidance,
        deferLoading: rec.deferLoading,
      })
      rec.tokens = null
      if (oldPlugin && oldPlugin !== pluginId) this.clearPluginIfUnused(oldPlugin)
      this.refresh()
    } else {
      this.pending.set(name, { manifest, ts: now })
      this.refresh()
    }
    // 统一幂等撤销：挂起中 → 删除挂起；已绑定（含挂起后注册绑定）→ 撤销回未纳管（同工具重新声明时旧 disposer 失效）
    return () => {
      if (disposed) return
      disposed = true
      const pend = this.pending.get(name)
      if (pend && pend.manifest === manifest) {
        this.pending.delete(name)
        this.clearPluginIfUnused(pluginId)
        this.refresh()
        return
      }
      const cur = this.records.get(name)
      if (!cur || cur.manifest !== manifest) return
      const hostTags = this.hostTags.get(name) ?? []
      const derived = this.derivedFor(name, cur.description, hostTags)
      this.replaceRecord(cur, {
        manifest: null,
        manifestStatus: 'unmanaged',
        pluginId: null,
        tags: [...derived.tags],
        availability: null,
        keywords: buildKeywords(name, null, this.cfg, derived.keywords),
      })
      cur.defDigest = defDigest({
        name,
        description: cur.description,
        parameters: cur.parameters,
        keywords: cur.keywords,
        guidance: cur.guidance,
        deferLoading: cur.deferLoading,
      })
      cur.tokens = null
      this.clearPluginIfUnused(pluginId)
      this.refresh()
    }
  }

  /** 某 plugin.id 已无任何声明时清理高水位/版本与未消费的挂起可用性（下次声明视为新一代）。 */
  private clearPluginIfUnused(pluginId: string): void {
    let used = false
    for (const r of this.records.values()) {
      if (r.manifest?.plugin.id === pluginId) {
        used = true
        break
      }
    }
    if (!used) {
      for (const p of this.pending.values()) {
        if (p.manifest.plugin.id === pluginId) {
          used = true
          break
        }
      }
    }
    if (used) return
    this.highWater.delete(pluginId)
    this.pluginVersions.delete(pluginId)
    for (const [tool, pendingAvail] of this.pendingAvailability) {
      if (pendingAvail.pluginId === pluginId) this.pendingAvailability.delete(tool)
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
    const name = report.toolName
    const now = this.opts.now()
    const rec = this.records.get(name)
    const pend = this.pending.get(name)
    // 归属解析（插件端 03 §2.1）：已绑定 manifest → plugin.id；挂起 manifest → plugin.id；否则 tool:name
    const bucket = rec?.manifest?.plugin.id ?? pend?.manifest.plugin.id ?? `tool:${name}`
    const ownerPlugin = rec?.manifest?.plugin.id ?? pend?.manifest.plugin.id ?? null
    const high = this.highWater.get(bucket) ?? 0
    if (report.revision <= high) {
      this.opts.onAudit?.({
        kind: 'availability_stale',
        actor: 'system',
        tool: name,
        reasonCode: 'GW-E-105',
        detail: { revision: report.revision },
      })
      return () => {}
    }
    this.highWater.set(bucket, report.revision)
    let disposed = false
    const prev = rec?.availability ?? null
    const verified: NonNullable<ToolRecord['availability']> = {
      available: report.available,
      revision: report.revision,
      ...(report.reasonCode ? { reasonCode: report.reasonCode } : {}),
    }
    if (rec) {
      rec.availability = verified
      this.refresh()
    } else if (this.pendingAvailability.size < Math.max(16, this.cfg.maxPoolTools)) {
      // 未归属上报缓冲 500ms 等待紧邻的 declare；已归属挂起声明则在注册时生效
      this.pendingAvailability.set(name, {
        report: verified,
        at: now,
        attributed: ownerPlugin !== null,
        pluginId: ownerPlugin,
      })
    }
    return () => {
      if (disposed) return
      disposed = true
      const cur = this.records.get(name)
      if (cur && cur.availability?.revision === report.revision) {
        cur.availability = prev
        this.refresh()
        return
      }
      const buffered = this.pendingAvailability.get(name)
      if (buffered && buffered.report.revision === report.revision) {
        this.pendingAvailability.delete(name)
      }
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
        const buffered = this.pendingAvailability.get(name)
        if (buffered && buffered.attributed) this.pendingAvailability.delete(name)
      }
    }
    for (const [name, buffered] of this.pendingAvailability) {
      if (!buffered.attributed && now - buffered.at > UNATTRIBUTED_AVAIL_TTL_MS)
        this.pendingAvailability.delete(name)
    }
    if (removed > 0) this.refresh()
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
    const hostTags = this.hostTags.get(rec.name) ?? []
    const derived = this.derivedFor(rec.name, rec.description, hostTags)
    const tags =
      rec.manifestStatus === 'managed' && rec.manifest ? [...rec.manifest.tags] : [...derived.tags]
    const kw = buildKeywords(
      rec.name,
      rec.manifest,
      this.cfg,
      rec.manifestStatus === 'managed' ? [] : derived.keywords,
    )
    const digest = defDigest({
      name: rec.name,
      description: rec.description,
      parameters: rec.parameters,
      keywords: kw,
      guidance: rec.guidance,
      deferLoading: rec.deferLoading,
    })
    const changed = digest !== rec.defDigest
    this.replaceRecord(rec, { keywords: kw, defDigest: digest, tags })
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
    } else if (
      next.pendingCount !== this.snapshot.pendingCount ||
      next.overflow !== this.snapshot.overflow ||
      !sameStrings(next.overflowNames, this.snapshot.overflowNames)
    ) {
      // 仅挂起/溢出元数据变化：刷新快照但不递增池版本（不触发会话 base 重算）
      this.snapshot = { ...next, version: this.version }
    }
    return this.snapshot
  }

  /** 快照中的不可变 ToolRecord 副本：隔离内部可变记录，保证旧 PoolSnapshot 不被后续上报/重建改写。 */
  private snapshotRecord(r: ToolRecord): ToolRecord {
    const manifest = r.manifest
      ? Object.freeze({
          ...r.manifest,
          tags: Object.freeze([...r.manifest.tags]) as unknown as string[],
          ...(r.manifest.hints ? { hints: Object.freeze({ ...r.manifest.hints }) } : {}),
        })
      : null
    const copy: ToolRecord = {
      ...r,
      keywords: Object.freeze([...r.keywords]) as unknown as string[],
      tags: Object.freeze([...r.tags]) as unknown as string[],
      availability: r.availability ? Object.freeze({ ...r.availability }) : null,
      manifest,
    }
    return Object.freeze(copy) as ToolRecord
  }

  private buildSnapshot(version: number): PoolSnapshot {
    const ordered = [...this.records.values()]
      .sort((a, b) => a.registrationOrder - b.registrationOrder || cmpStr(a.name, b.name))
      .map((r) => this.snapshotRecord(r))
    const names = ordered.map((r) => r.name)
    const byName = new Map<string, ToolRecord>(ordered.map((r) => [r.name, r]))
    const available = ordered.filter((r) => r.availability === null || r.availability.available)
    const availableNames = new Set(available.map((r) => r.name))
    let managed = 0
    let unmanaged = 0
    for (const r of ordered) {
      if (r.manifestStatus === 'managed') managed += 1
      else unmanaged += 1
    }
    const internalNames = [...this.internalNames].sort(cmpStr)
    const sigBody = ordered
      .map(
        (r) =>
          `${r.name}|${r.defDigest}|${r.manifestStatus}|${r.pluginId ?? ''}|${r.availability ? `${r.availability.available}:${r.availability.reasonCode ?? ''}:${r.availability.revision}` : '-'}|${r.keywords.join(',')}|${r.tags.join(',')}`,
      )
      .join('\n')
    const internalPart = internalNames.length > 0 ? `\ninternal:${internalNames.join(',')}` : ''
    const signature = sha256Hex(`tg1:pool\0${sigBody}${internalPart}`).slice(0, 32)
    const totalTokens = ordered.reduce((sum, r) => sum + (r.tokens ?? 0), 0)
    const deferLoadingCount = ordered.reduce((sum, r) => sum + (r.deferLoading ? 1 : 0), 0)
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
      overflowNames: Object.freeze([...this.overflowNames]) as readonly string[],
      internalNames: Object.freeze(internalNames) as readonly string[],
      deferLoadingCount,
    })
  }
}

export type { PoolSnapshot }
