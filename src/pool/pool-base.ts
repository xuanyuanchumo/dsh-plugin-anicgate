import type { AuditEvent, ToolManifest } from '../contracts.js'
import type { Config } from '../config.js'
import type { PoolSnapshot, ToolRecord } from '../model/types.js'
import { dedupe } from '../util/text.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { TtlLruCache } from '../shared/lru.js'
import { deriveDescriptionKeywords, deriveUnmanagedTags } from './derive.js'
import { TAG_RE, type HostToolDef } from './tool-def.js'
export {
  buildKeywords,
  normalizeKeyword,
  validateAvailability,
  validateManifest,
  type AvailabilityResult,
  type HostToolDef,
  type ManifestResult,
} from './tool-def.js'

export interface PoolOptions {
  now: () => number
  onAudit?: (event: Omit<AuditEvent, 'ts'>) => void
  /** v1.25：元数据缓存变化时通知 owner 防抖落盘。 */
  onCacheDirty?: () => void
}

/** v1.25：池元数据缓存条目（可序列化到 gateway-state.json）。 */
export interface PoolDerivedCacheEntry {
  name: string
  key: string
  tags: string[]
  keywords: string[]
}

export interface PoolCacheSnapshot {
  synonymsKey: string
  derived: PoolDerivedCacheEntry[]
  tokens: Array<[string, number]>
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

export const PENDING_TTL_MS = 60_000

export function sanitizeHostTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  return dedupe(tags.filter((t): t is string => typeof t === 'string' && TAG_RE.test(t))).slice(
    0,
    8,
  )
}

export function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/**
 * 工具池：宿主定义 + 插件声明 + 可用性上报 → 不可变快照。
 * 不调用任何宿主修改 API；重建失败保留旧快照（由调用方捕获）。
 */
export abstract class PoolRegistryBase {
  protected abstract buildSnapshot(version: number): PoolSnapshot
  protected abstract expirePending(name: string): void
  protected abstract refresh(): PoolSnapshot
  abstract rebuild(defs: readonly HostToolDef[]): PoolSnapshot
  protected abstract rebindKeywords(rec: ToolRecord): void
  protected abstract replaceRecord(
    rec: ToolRecord,
    patch: Partial<Omit<ToolRecord, 'name' | 'registrationOrder' | 'firstSeenAt'>>,
  ): void
  protected readonly opts: PoolOptions
  protected cfg: Config
  protected records = new Map<string, ToolRecord>()
  protected pending = new Map<string, PendingEntry>()
  protected pendingAvailability = new Map<string, PendingAvailability>()
  protected hostTags = new Map<string, string[]>()
  protected pluginVersions = new Map<string, string>()
  protected highWater = new Map<string, number>()
  protected overflow = 0
  protected overflowNames: string[] = []
  protected capacity: number | null = null
  protected capacityExpanded = false
  /** v1.20：网关自身注册的内部工具名（始终常驻，不占 maxBaseTools 配额）。 */
  protected internalNames = new Set<string>()
  /** v1.24：宿主官方插件 id 集合（来自动态插件目录；驱动官方核心自动注入）。 */
  protected officialPlugins = new Set<string>()
  /** v1.25：未纳管工具动态元数据缓存（O(1) TTL-LRU，取代无界 Map；可持久化）。 */
  protected derivedCache!: TtlLruCache<string, { key: string; tags: string[]; keywords: string[] }>
  /** v1.25：工具定义摘要 → token 估算缓存（defDigest 稳定键，跨重建/重启复用）。 */
  protected tokenCache!: TtlLruCache<string, number>
  protected synonymsKey = ''
  protected version = 0
  protected snapshot: PoolSnapshot
  protected lastDefs: HostToolDef[] = []
  /** v1.26：批量上报/撤销期间合并 refresh，避免 N 次 O(N log N) 快照重建（N² 退化）。 */
  protected batchDepth = 0
  protected batchRefresh = false

  constructor(cfg: Config, opts: PoolOptions) {
    this.cfg = cfg
    this.opts = opts
    this.synonymsKey = JSON.stringify(cfg.synonyms)
    const cacheCap = Math.max(512, cfg.maxPoolTools * 2)
    this.derivedCache = new TtlLruCache(cacheCap, 7 * 86_400_000, opts.now)
    this.tokenCache = new TtlLruCache(Math.max(1024, cacheCap * 2), 30 * 86_400_000, opts.now)
    this.snapshot = this.buildSnapshot(0)
  }

  /** v1.25：从持久化状态恢复池元数据/token 缓存（同义词表不一致时丢弃派生缓存）。 */
  loadCache(snapshot: PoolCacheSnapshot | null | undefined): void {
    if (!snapshot || typeof snapshot !== 'object') return
    const derivedLen = Array.isArray(snapshot.derived) ? snapshot.derived.length : 0
    const tokenLen = Array.isArray(snapshot.tokens) ? snapshot.tokens.length : 0
    // v1.26：恢复前先按快照规模扩容，避免大工具池（>512）启动加载时 LRU 提前淘汰缓存。
    const derivedCap = Math.max(512, derivedLen * 2, this.records.size * 2)
    this.derivedCache.resize(derivedCap)
    this.tokenCache.resize(Math.max(1024, tokenLen * 2, derivedCap * 2))
    if (snapshot.synonymsKey === this.synonymsKey && Array.isArray(snapshot.derived)) {
      for (const e of snapshot.derived.slice(0, derivedCap)) {
        if (typeof e?.name !== 'string' || !TOOL_NAME_RE.test(e.name)) continue
        if (typeof e.key !== 'string' || e.key.length > 8192) continue
        if (!Array.isArray(e.tags) || !Array.isArray(e.keywords)) continue
        const tags = e.tags
          .filter((t): t is string => typeof t === 'string' && TAG_RE.test(t))
          .slice(0, 16)
        const keywords = e.keywords
          .filter((k): k is string => typeof k === 'string' && k.length <= 48)
          .slice(0, 64)
        this.derivedCache.set(e.name, { key: e.key, tags, keywords })
      }
    }
    if (Array.isArray(snapshot.tokens)) {
      for (const pair of snapshot.tokens.slice(0, Math.max(1024, tokenLen * 2, derivedCap * 2))) {
        if (!Array.isArray(pair) || pair.length !== 2) continue
        const [digest, value] = pair
        if (
          typeof digest !== 'string' ||
          digest.length < 8 ||
          digest.length > 128 ||
          typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < 0
        )
          continue
        this.tokenCache.set(digest, Math.floor(value))
      }
    }
    this.refresh()
  }

  /** v1.25：导出可持久化缓存快照（有界，由 LRU 容量控制）。 */
  exportCache(): PoolCacheSnapshot {
    return {
      synonymsKey: this.synonymsKey,
      derived: this.derivedCache.entries().map(([name, e]) => ({
        name,
        key: e.key,
        tags: [...e.tags],
        keywords: [...e.keywords],
      })),
      tokens: this.tokenCache.entries().map(([digest, value]) => [digest, value]),
    }
  }

  cacheStats(): NonNullable<PoolSnapshot['cache']> {
    return this.derivedCache.stats()
  }

  protected rescheduleCache(): void {
    const cap = Math.max(512, this.records.size * 2)
    this.derivedCache.resize(cap)
    this.tokenCache.resize(Math.max(1024, cap * 2))
  }

  protected markCacheDirty(): void {
    try {
      this.opts.onCacheDirty?.()
    } catch {
      // 缓存落盘调度失败不影响策略主流程
    }
  }

  /** v1.26：批量变更期间只标记，批次结束时统一重建一次快照。 */
  protected requestRefresh(): void {
    if (this.batchDepth > 0) {
      this.batchRefresh = true
      return
    }
    this.refresh()
  }

  setConfig(cfg: Config): void {
    const poolCapChanged = cfg.maxPoolTools !== this.cfg.maxPoolTools
    const synonymsChanged = JSON.stringify(cfg.synonyms) !== this.synonymsKey
    this.cfg = cfg
    this.synonymsKey = JSON.stringify(cfg.synonyms)
    if (synonymsChanged) {
      this.derivedCache.clear()
      this.markCacheDirty()
    }
    this.rescheduleCache()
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

  protected isOfficialTool(def: HostToolDef, pluginId: string | null): boolean {
    if (def.official === true) return true
    return pluginId !== null && this.officialPlugins.has(pluginId)
  }

  /** 未纳管工具动态元数据（带 TTL-LRU 缓存；仅依赖名称/描述/宿主标签/同义词表）。 */
  protected derivedFor(
    name: string,
    description: string,
    hostTags: readonly string[],
  ): { tags: string[]; keywords: string[] } {
    const desc = description.slice(0, 4000)
    const key = `${this.synonymsKey}\u0000${hostTags.join(',')}\u0000${desc}`
    const hit = this.derivedCache.get(name)
    if (hit && hit.key === key) return hit
    if (hit) this.derivedCache.delete(name)
    const tags = deriveUnmanagedTags(name, desc, hostTags, this.cfg)
    const keywords = deriveDescriptionKeywords(name, desc)
    const value = { key, tags, keywords }
    this.derivedCache.set(name, value)
    this.markCacheDirty()
    return value
  }

  current(): PoolSnapshot {
    return this.snapshot
  }
}
