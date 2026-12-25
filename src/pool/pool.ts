/** v1.36：工具池注册表对外入口（从 pool/pool.ts 拆分）：关键词重绑、记录替换与快照构建。 */
import { defDigest, estimateToolTokens } from '../cache/fingerprint.js'
import { sha256Hex } from '../cache/sha256.js'
import type { PoolSnapshot, ToolRecord } from '../model/types.js'
import { cmpStr } from '../util/text.js'
import { buildKeywords } from './tool-def.js'
import { sameStrings } from './pool-base.js'
import { PoolDeclareLayer } from './pool-declare.js'

export { PoolDeclareLayer } from './pool-declare.js'
export type { PoolOptions, PoolDerivedCacheEntry, PoolCacheSnapshot } from './pool-base.js'
export {
  buildKeywords,
  normalizeKeyword,
  validateAvailability,
  validateManifest,
  type AvailabilityResult,
  type HostToolDef,
  type ManifestResult,
} from './tool-def.js'

export class PoolRegistry extends PoolDeclareLayer {
  protected rebindKeywords(rec: ToolRecord): void {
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

  protected replaceRecord(
    rec: ToolRecord,
    patch: Partial<Omit<ToolRecord, 'name' | 'registrationOrder' | 'firstSeenAt'>>,
  ): void {
    Object.assign(rec, patch)
  }

  protected refresh(): PoolSnapshot {
    let dirty = false
    for (const rec of this.records.values()) {
      if (rec.tokens !== null) continue
      const cached = this.tokenCache.get(rec.defDigest)
      if (cached !== undefined) {
        rec.tokens = cached
      } else {
        rec.tokens = estimateToolTokens(rec)
        this.tokenCache.set(rec.defDigest, rec.tokens)
        dirty = true
      }
    }
    if (dirty) this.markCacheDirty()
    const next = this.buildSnapshot(this.version + 1)
    if (next.signature !== this.snapshot.signature) {
      this.version += 1
      this.snapshot = { ...next, version: this.version }
    } else if (
      next.pendingCount !== this.snapshot.pendingCount ||
      next.overflow !== this.snapshot.overflow ||
      !sameStrings(next.overflowNames, this.snapshot.overflowNames) ||
      next.capacity !== this.snapshot.capacity ||
      next.capacityExpanded !== this.snapshot.capacityExpanded ||
      JSON.stringify(next.cache) !== JSON.stringify(this.snapshot.cache)
    ) {
      // 仅挂起/容量/缓存观测元数据变化：刷新快照但不递增池版本（不触发会话 base 重算）
      this.snapshot = { ...next, version: this.version }
    }
    return this.snapshot
  }

  /** 快照中的不可变 ToolRecord 副本：隔离内部可变记录，保证旧 PoolSnapshot 不被后续上报/重建改写。 */
  protected snapshotRecord(r: ToolRecord): ToolRecord {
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

  protected buildSnapshot(version: number): PoolSnapshot {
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
      capacity: this.capacity,
      capacityExpanded: this.capacityExpanded,
      cache: this.derivedCache.stats(32),
      internalNames: Object.freeze(internalNames) as readonly string[],
      deferLoadingCount,
    })
  }
}

export type { PoolSnapshot }
