/** v1.36：工具池注册表层（从 pool/pool.ts 拆分）：声明/可用性上报/挂起清理。 */
import { defDigest } from '../cache/fingerprint.js'
import type { ToolRecord } from '../model/types.js'
import {
  UNATTRIBUTED_AVAIL_TTL_MS,
  buildKeywords,
  validateAvailability,
  validateManifest,
} from './tool-def.js'
import { PENDING_TTL_MS } from './pool-base.js'
import { PoolRebuildLayer } from './pool-rebuild.js'

export abstract class PoolDeclareLayer extends PoolRebuildLayer {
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
  protected clearPluginIfUnused(pluginId: string): void {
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
      this.requestRefresh()
    } else if (this.pendingAvailability.size < Math.max(1024, this.records.size * 2)) {
      // v1.26：动态缓冲上限（maxPoolTools=0 不再退化为 16）；未归属上报缓冲 500ms 等待紧邻的 declare。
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
        this.requestRefresh()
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
    this.batchDepth += 1
    try {
      for (const r of Array.isArray(reports) ? reports : [])
        disposers.push(this.reportAvailability(r))
    } finally {
      this.batchDepth -= 1
      if (this.batchDepth === 0 && this.batchRefresh) {
        this.batchRefresh = false
        this.refresh()
      }
    }
    return () => {
      this.batchDepth += 1
      try {
        for (const d of disposers) d()
      } finally {
        this.batchDepth -= 1
        if (this.batchDepth === 0 && this.batchRefresh) {
          this.batchRefresh = false
          this.refresh()
        }
      }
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

  protected expirePending(name: string): void {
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
}
