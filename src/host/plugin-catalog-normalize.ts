/**
 * v1.32：宿主插件目录纯规范化/清洗域（从 host/plugin-catalog.ts 拆分）。
 * 承载目录记录上限常量、本地化文本/图标清洗、各来源（inventory/bundles/loader）快照聚合、
 * 目录二次防御 sanitize 与空目录构造；全部为无 IO 的纯函数，不直接访问宿主服务。
 */
import type { LocalizedPluginText, PoolPluginOrigin, PoolPluginPhase } from '../contracts.js'
import {
  normalizePluginId,
  type HostLoaderEntryLike,
  type HostLoaderLike,
} from './plugin-owners.js'

// 运行时构造官方包 scope 前缀，避免把宿主作用域包名以静态字面量打入产物。
const OFFICIAL_SCOPE_PREFIX = [64, 100, 101, 101, 112, 115, 101, 101, 107, 45, 97, 105, 47]
  .map((code) => String.fromCharCode(code))
  .join('')

export interface HostPluginCatalogRecord {
  pluginId: string
  title: LocalizedPluginText
  description?: LocalizedPluginText
  version?: string
  icon?: string
  enabled: boolean
  phase: PoolPluginPhase
  origin: PoolPluginOrigin
  installed: boolean
  presets?: string[]
}

export interface HostPluginCatalog {
  supported: boolean
  sources: string[]
  capturedAt: number
  totalHostPlugins: number
  activeHostPlugins: number
  installedHostPlugins: number
  plugins: HostPluginCatalogRecord[]
}

export const MAX_CATALOG_RECORDS = 600
const MAX_TITLE_CHARS = 80
const MAX_DESCRIPTION_CHARS = 280
const MAX_VERSION_CHARS = 32
const MAX_ICON_CHARS = 24_576
const MAX_PRESETS_PER_RECORD = 8
export const DEFAULT_TIMEOUT_MS = 3_000

const ICON_DATA_URL_RE = /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/i
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return ''
  let sanitized = ''
  for (const ch of raw) {
    const code = ch.charCodeAt(0)
    sanitized += code <= 0x1f || code === 0x7f ? ' ' : ch
  }
  const cleaned = sanitized.replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned
}

/** 解析宿主 LocalizedText 或普通字符串；仅保留 zh/en，未知对象取首个非空字符串。 */
export function readLocalizedPluginText(
  raw: unknown,
  max: number,
): LocalizedPluginText | undefined {
  if (typeof raw === 'string') {
    const value = cleanText(raw, max)
    return value ? { en: value } : undefined
  }
  if (!raw || typeof raw !== 'object') return undefined
  try {
    const rec = raw as Record<string, unknown>
    const zh = cleanText(rec.zh ?? rec['zh-CN'] ?? rec['zh-Hans'] ?? rec['zh_cn'] ?? rec.zh_CN, max)
    const en = cleanText(rec.en ?? rec['en-US'] ?? rec.en_US, max)
    if (zh || en) {
      const out: LocalizedPluginText = {}
      if (zh) out.zh = zh
      if (en) out.en = en
      return out
    }
    for (const value of Object.values(rec)) {
      const fallback = cleanText(value, max)
      if (fallback) return { en: fallback }
    }
  } catch {
    // 宿主对象 getter 抛错时安全跳过
  }
  return undefined
}

function mergeLocalizedText(
  base: LocalizedPluginText | undefined,
  incoming: LocalizedPluginText | undefined,
): LocalizedPluginText | undefined {
  if (!incoming) return base
  if (!base) return { ...incoming }
  const out: LocalizedPluginText = { ...base }
  if (!out.zh && incoming.zh) out.zh = incoming.zh
  if (!out.en && incoming.en) out.en = incoming.en
  return out
}

/** 限制图标为白名单 base64 data URL，拒绝 HTML/SVG 文本、脚本 URL 与超大负载。 */
export function sanitizePluginIcon(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  if (!value || value.length > MAX_ICON_CHARS) return undefined
  return ICON_DATA_URL_RE.test(value) ? value : undefined
}

function normalizePhase(raw: unknown): PoolPluginPhase {
  if (typeof raw === 'string') {
    const value = raw.trim().toLowerCase()
    if (
      value === 'active' ||
      value === 'loading' ||
      value === 'pending' ||
      value === 'failed' ||
      value === 'unloading'
    ) {
      return value
    }
    return null
  }
  if (typeof raw === 'number') {
    switch (raw) {
      case 0:
        return 'pending'
      case 1:
        return 'loading'
      case 2:
        return 'active'
      case 3:
        return 'failed'
      case 4:
        return 'unloading'
      default:
        return null
    }
  }
  return null
}

function normalizeEnabled(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw
  // 'conditional' 表示宿主无法在未挂载状态求值 disabled 表达式，按未禁用处理。
  if (raw === 'conditional') return true
  return null
}

function normalizeVersion(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  if (!value || value.length > MAX_VERSION_CHARS || !VERSION_RE.test(value)) return undefined
  return value
}

export interface MutableRecord {
  pluginId: string
  title?: LocalizedPluginText
  description?: LocalizedPluginText
  version?: string
  icon?: string
  enabledTrue: boolean
  enabledFalseSeen: boolean
  phases: Set<Exclude<PoolPluginPhase, null>>
  official: boolean
  bundleInstalled: boolean
  presetSeen: boolean
  presets: string[]
}

export function ensureRecord(
  map: Map<string, MutableRecord>,
  moduleName: unknown,
  isOfficial: boolean,
): MutableRecord | null {
  const pluginId = normalizePluginId(moduleName)
  if (!pluginId) return null
  const officialModule =
    isOfficial ||
    (typeof moduleName === 'string' && moduleName.trim().startsWith(OFFICIAL_SCOPE_PREFIX))
  let record = map.get(pluginId)
  if (!record) {
    if (map.size >= MAX_CATALOG_RECORDS) return null
    record = {
      pluginId,
      enabledTrue: false,
      enabledFalseSeen: false,
      phases: new Set(),
      official: officialModule,
      bundleInstalled: false,
      presetSeen: false,
      presets: [],
    }
    map.set(pluginId, record)
  } else if (officialModule) {
    record.official = true
  }
  return record
}

function applyEnabled(record: MutableRecord, raw: unknown): void {
  const enabled = normalizeEnabled(raw)
  if (enabled === true) record.enabledTrue = true
  else if (enabled === false) record.enabledFalseSeen = true
}

function applyPhase(record: MutableRecord, raw: unknown): void {
  const phase = normalizePhase(raw)
  if (phase) record.phases.add(phase)
}

function applyMeta(record: MutableRecord, meta: unknown, descriptionFallback?: unknown): void {
  const obj = meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : null
  if (obj) {
    record.title = mergeLocalizedText(
      record.title,
      readLocalizedPluginText(obj.title, MAX_TITLE_CHARS),
    )
    record.description = mergeLocalizedText(
      record.description,
      readLocalizedPluginText(obj.description, MAX_DESCRIPTION_CHARS),
    )
    if (!record.icon) record.icon = sanitizePluginIcon(obj.icon)
    // meta.error 是宿主读取包元数据的诊断，不代表插件运行失败；不写入 UI。
  }
  if (!record.description && descriptionFallback !== undefined) {
    record.description = readLocalizedPluginText(descriptionFallback, MAX_DESCRIPTION_CHARS)
  }
}

function addPresetName(record: MutableRecord, presetId: unknown): void {
  if (typeof presetId !== 'string') return
  const clean = cleanText(presetId, 48)
  if (!clean || record.presets.includes(clean)) return
  if (record.presets.length >= MAX_PRESETS_PER_RECORD) return
  record.presets.push(clean)
}

export function applyInventorySnapshot(
  records: Map<string, MutableRecord>,
  snapshot: unknown,
): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false
  const snap = snapshot as { entries?: unknown; agentPresets?: unknown }
  let touched = false
  if (Array.isArray(snap.entries)) {
    touched = true
    for (const item of snap.entries) {
      if (!item || typeof item !== 'object') continue
      const entry = item as Record<string, unknown>
      if (entry.group === true) continue
      const moduleName = entry.moduleName
      const record = ensureRecord(records, moduleName, false)
      if (!record) continue
      const meta = entry.meta as Record<string, unknown> | undefined
      applyMeta(record, meta)
      applyEnabled(record, entry.enabled)
      applyPhase(record, entry.fiberPhase)
    }
  }
  if (Array.isArray(snap.agentPresets)) {
    touched = true
    for (const item of snap.agentPresets) {
      if (!item || typeof item !== 'object') continue
      const preset = item as Record<string, unknown>
      if (typeof preset.broken === 'string' && preset.broken.length > 0) continue
      const presetId = preset.id
      const rows = Array.isArray(preset.rows) ? preset.rows : []
      for (const rowItem of rows) {
        if (!rowItem || typeof rowItem !== 'object') continue
        const row = rowItem as Record<string, unknown>
        const record = ensureRecord(records, row.moduleName, false)
        if (!record) continue
        record.presetSeen = true
        addPresetName(record, presetId)
        applyMeta(record, row.meta)
        applyEnabled(record, row.enabled)
        applyPhase(record, row.fiberPhase)
      }
    }
  }
  return touched
}

export function applyBundles(records: Map<string, MutableRecord>, bundles: unknown): boolean {
  if (!Array.isArray(bundles)) return false
  let touched = false
  for (const item of bundles) {
    if (!item || typeof item !== 'object') continue
    const bundle = item as Record<string, unknown>
    const installed = bundle.installed === true
    const official = bundle.official === true
    const pluginId = normalizePluginId(bundle.name)
    if (!pluginId) continue
    // 离线官方目录中的未安装 bundle 不代表本机已安装，不纳入工具池目录。
    if (!installed && !records.has(pluginId)) continue
    const record = ensureRecord(records, bundle.name, official)
    if (!record) continue
    touched = true
    if (installed) record.bundleInstalled = true
    if (official) record.official = true
    applyEnabled(record, bundle.enabled)
    applyMeta(record, bundle.meta, bundle.description)
    const version = normalizeVersion(bundle.version)
    if (version && !record.version) record.version = version
  }
  return touched
}

export function applyLoaderEntries(
  records: Map<string, MutableRecord>,
  loader: HostLoaderLike,
): boolean {
  let entries: Iterable<HostLoaderEntryLike> | null = null
  try {
    if (typeof loader.entries !== 'function') return false
    entries = loader.entries()
  } catch {
    return false
  }
  if (!entries) return false
  let touched = false
  try {
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue
      const options = entry.options
      if (!options || typeof options !== 'object') continue
      if ((options as { group?: unknown }).group === true) continue
      const moduleName = options.name
      const record = ensureRecord(records, moduleName, false)
      if (!record) continue
      touched = true
      const disabled = (entry as { disabled?: unknown }).disabled
      if (disabled === true) applyEnabled(record, false)
      else applyEnabled(record, true)
      // 标题兜底在最终聚合阶段统一补 pluginId，避免 loader 占位标题阻止后续 inventory 英文标题合并。
    }
  } catch {
    // entries() 迭代器异常时保留已聚合结果
  }
  return touched
}

const ALLOWED_SOURCES = new Set(['loader', 'pluginInventory', 'bundles'])
const ALLOWED_ORIGINS = new Set(['official', 'installed', 'runtime', 'preset'])

function finiteCount(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return 0
  return Math.min(Math.floor(raw), 1_000_000)
}

/** 二次防御：任何进入核心状态的目录快照都重新裁剪、白名单校验并去重（不信任上游对象）。 */
export function sanitizeHostPluginCatalog(raw: unknown): HostPluginCatalog {
  const fallback = emptyHostPluginCatalog()
  if (!raw || typeof raw !== 'object') return fallback
  try {
    const input = raw as Record<string, unknown>
    const rawSources = Array.isArray(input.sources) ? input.sources : []
    const sources: string[] = []
    for (const s of rawSources) {
      if (typeof s === 'string' && ALLOWED_SOURCES.has(s) && !sources.includes(s)) sources.push(s)
    }
    const plugins: HostPluginCatalogRecord[] = []
    const seen = new Set<string>()
    if (Array.isArray(input.plugins)) {
      for (const item of input.plugins) {
        if (plugins.length >= MAX_CATALOG_RECORDS) break
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        const pluginId = normalizePluginId(rec.pluginId)
        if (!pluginId || seen.has(pluginId)) continue
        seen.add(pluginId)
        const title = readLocalizedPluginText(rec.title, MAX_TITLE_CHARS) ?? { en: pluginId }
        const description = readLocalizedPluginText(rec.description, MAX_DESCRIPTION_CHARS)
        const version = normalizeVersion(rec.version)
        const icon = sanitizePluginIcon(rec.icon)
        const phase = normalizePhase(rec.phase)
        const originRaw = typeof rec.origin === 'string' ? rec.origin : ''
        const origin: PoolPluginOrigin = ALLOWED_ORIGINS.has(originRaw)
          ? (originRaw as PoolPluginOrigin)
          : 'runtime'
        const out: HostPluginCatalogRecord = {
          pluginId,
          title,
          enabled: rec.enabled !== false,
          phase,
          origin,
          installed: rec.installed === true,
        }
        if (description) out.description = description
        if (version) out.version = version
        if (icon) out.icon = icon
        if (Array.isArray(rec.presets)) {
          const presets: string[] = []
          for (const p of rec.presets) {
            const clean = cleanText(p, 48)
            if (clean && !presets.includes(clean) && presets.length < MAX_PRESETS_PER_RECORD)
              presets.push(clean)
          }
          if (presets.length > 0) out.presets = presets
        }
        plugins.push(out)
      }
    }
    plugins.sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0))
    return {
      supported: input.supported === true && sources.length > 0,
      sources,
      capturedAt: finiteCount(input.capturedAt),
      totalHostPlugins: finiteCount(input.totalHostPlugins),
      activeHostPlugins: finiteCount(input.activeHostPlugins),
      installedHostPlugins: finiteCount(input.installedHostPlugins),
      plugins,
    }
  } catch {
    return fallback
  }
}

/** 空目录（旧宿主或未采集前使用）。 */
export function emptyHostPluginCatalog(capturedAt = 0): HostPluginCatalog {
  return {
    supported: false,
    sources: [],
    capturedAt,
    totalHostPlugins: 0,
    activeHostPlugins: 0,
    installedHostPlugins: 0,
    plugins: [],
  }
}
