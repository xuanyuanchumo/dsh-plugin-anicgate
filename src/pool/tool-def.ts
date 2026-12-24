/**
 * v1.31：工具声明/可用性校验、宿主工具定义与关键词构建（从 pool/pool.ts 拆分的纯函数域）。
 * 不含池状态、缓存或定时器；PoolRegistry 导入复用这些校验与派生函数。
 */
import type { AvailabilityReason, ToolAvailability, ToolManifest } from '../contracts.js'
import type { Config } from '../config.js'
import { TOOL_NAME_RE, toolNameTokens } from '../shared/tool-name.js'
import { canonicalize } from '../util/canonical.js'
import { dedupe } from '../util/text.js'

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/
export const TAG_RE = /^[a-z][a-z0-9-]{0,31}$/
const KEYWORD_RE = /^[\p{L}\p{N}_-]+$/u
export const UNATTRIBUTED_AVAIL_TTL_MS = 500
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
