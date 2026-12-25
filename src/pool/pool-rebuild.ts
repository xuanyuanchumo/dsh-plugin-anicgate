/** v1.36：工具池注册表层（从 pool/pool.ts 拆分）：由宿主工具定义重建与增量回收。 */
import type { ToolManifest } from '../contracts.js'
import { defDigest } from '../cache/fingerprint.js'
import type { ManifestStatus, PoolSnapshot, ToolRecord } from '../model/types.js'
import { cmpStr } from '../util/text.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { effectivePoolCapacity } from '../shared/limits.js'
import { UNATTRIBUTED_AVAIL_TTL_MS, buildKeywords, type HostToolDef } from './tool-def.js'
import { PENDING_TTL_MS, PoolRegistryBase, sanitizeHostTags, sameStrings } from './pool-base.js'

export abstract class PoolRebuildLayer extends PoolRegistryBase {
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
    // v1.26：新增记录前按本轮规模预扩容，避免首次重建 >512 工具时派生缓存边写边淘汰。
    const preCap = Math.max(512, validOrder.length * 2)
    this.derivedCache.resize(preCap)
    this.tokenCache.resize(Math.max(1024, preCap * 2))
    for (const [name, rec] of this.records) {
      if (!validNames.has(name)) {
        rec.registered = false
        this.records.delete(name)
        this.hostTags.delete(name)
        this.derivedCache.delete(name)
      }
    }
    // v1.25：取消硬容量截断 —— 宿主提供的全部合法工具一律保留；配置仅作为软容量下限，
    // 实际容量按观测工具数动态扩容（C = max(cfg, N)，cfg=0 表示不设上限），overflow 恒为 0。
    const existingOrdered = [...this.records.values()].sort(
      (a, b) => a.registrationOrder - b.registrationOrder,
    )
    const existingNames = new Set(existingOrdered.map((r) => r.name))
    const candidateNames = [
      ...existingOrdered.map((r) => r.name),
      ...validOrder.filter((n) => !existingNames.has(n)),
    ]
    const keepNames = new Set(candidateNames)
    const overflowNames: string[] = []
    this.capacity = effectivePoolCapacity(this.cfg.maxPoolTools, validOrder.length)
    this.capacityExpanded = this.cfg.maxPoolTools > 0 && validOrder.length > this.cfg.maxPoolTools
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
    // v1.26：记录集合已更新后再按最终工具数调整缓存容量，避免首次 rebuild 用旧 size=0 缩小缓存。
    this.rescheduleCache()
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
}
