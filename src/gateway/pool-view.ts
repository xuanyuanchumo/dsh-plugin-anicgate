/**
 * v1.30：面板工具池/插件目录投影纯函数域（从 gateway/core.ts 的 poolEntries / poolPlugins 拆分）。
 * 输入工具池快照、会话条目、工作空间视图、基础集与宿主插件目录，输出面板 DTO；不读写存储。
 */
import type { PoolEntry, PoolPluginInfo, PoolPluginsEnvelope } from '../contracts.js'
import type { Config } from '../config.js'
import type { HostPluginCatalog } from '../host/plugin-catalog.js'
import type { PoolSnapshot } from '../model/types.js'
import { isManualOnly, isProgressive } from '../pool/derive.js'
import type { SessionEntry } from '../session/session.js'
import type { WorkspaceView } from '../workspace/types.js'

export interface PoolEntriesInput {
  cfg: Config
  pool: PoolSnapshot
  entry: SessionEntry | undefined
  view: WorkspaceView | null
  /** 当前会话基础集（entry 为 undefined 或 PTC 直通时为空集）。 */
  baseSet: ReadonlySet<string>
}

/** 面板工具池列表（pool + 会话状态视图）。 */
export function buildPoolEntries(input: PoolEntriesInput): PoolEntry[] {
  const { cfg, pool, entry, view, baseSet } = input
  const wsDenied = (name: string): boolean =>
    view !== null && view.mode === 'custom' && view.denied.has(name)
  const progressive = isProgressive(cfg)
  return pool.all.map((rec) => {
    let stateLabel: PoolEntry['state']
    let deniedBy: PoolEntry['deniedBy']
    const manual = isManualOnly(rec, cfg)
    if (entry) {
      if (entry.state.activeSet.has(rec.name) || pool.internalNames.includes(rec.name))
        stateLabel = 'active'
      else if (entry.state.suspended.has(rec.name)) stateLabel = 'suspended'
      else if (wsDenied(rec.name)) {
        stateLabel = 'denied'
        deniedBy = 'workspace'
      } else if (entry.state.denied.has(rec.name)) {
        stateLabel = 'denied'
        deniedBy = 'user'
      } else if (manual) stateLabel = 'manual'
      else stateLabel = 'absent'
    } else {
      stateLabel = manual ? 'manual' : 'absent'
    }
    const item: PoolEntry = {
      name: rec.name,
      managed: rec.manifestStatus === 'managed',
      available: rec.availability === null || rec.availability.available,
      tokens: rec.tokens,
      tags: [...rec.tags],
      baseCandidate: baseSet.has(rec.name),
      state: stateLabel,
      pluginId: rec.pluginId,
    }
    if (rec.manifestStatus !== 'managed' && progressive) item.inferred = true
    if (deniedBy) item.deniedBy = deniedBy
    if (rec.availability?.reasonCode) item.reasonCode = rec.availability.reasonCode
    return item
  })
}

/** 面板工具池插件目录：宿主已安装插件元数据 + 当前工具池分组计数（v1.19）。 */
export function buildPoolPlugins(
  entries: readonly PoolEntry[],
  catalog: HostPluginCatalog,
): PoolPluginsEnvelope {
  const counts = new Map<string, { total: number; available: number; managed: number }>()
  let unownedCount = 0
  for (const entry of entries) {
    if (typeof entry.pluginId !== 'string' || entry.pluginId.length === 0) {
      unownedCount += 1
      continue
    }
    const current = counts.get(entry.pluginId) ?? { total: 0, available: 0, managed: 0 }
    current.total += 1
    if (entry.available) current.available += 1
    if (entry.managed) current.managed += 1
    counts.set(entry.pluginId, current)
  }
  const byId = new Map<string, PoolPluginInfo>()
  for (const record of catalog.plugins) {
    const count = counts.get(record.pluginId)
    // 仅返回当前工具池有工具的插件，以及宿主已安装的第三方插件（即使暂未提供工具）。
    if (!count && !record.installed) continue
    const info: PoolPluginInfo = {
      pluginId: record.pluginId,
      title: record.title ?? { en: record.pluginId },
      enabled: record.enabled !== false,
      phase: record.phase ?? null,
      origin: record.origin ?? 'runtime',
      installed: record.installed === true,
      toolCount: count?.total ?? 0,
      availableCount: count?.available ?? 0,
      managedCount: count?.managed ?? 0,
    }
    if (record.description) info.description = record.description
    if (record.version) info.version = record.version
    if (record.icon) info.icon = record.icon
    if (Array.isArray(record.presets) && record.presets.length > 0)
      info.presets = record.presets.slice(0, 8)
    byId.set(record.pluginId, info)
  }
  for (const [pluginId, count] of counts) {
    if (byId.has(pluginId)) continue
    // 宿主未暴露插件清单或清单缺少该插件时的合成条目：保证分组/筛选仍可用。
    byId.set(pluginId, {
      pluginId,
      title: { en: pluginId },
      enabled: true,
      phase: null,
      origin: 'runtime',
      installed: false,
      toolCount: count.total,
      availableCount: count.available,
      managedCount: count.managed,
    })
  }
  const plugins = [...byId.values()].sort((a, b) =>
    a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0,
  )
  return {
    supported: catalog.supported === true,
    sources: catalog.sources.slice(),
    capturedAt: catalog.capturedAt,
    hostPluginTotal: catalog.totalHostPlugins,
    hostPluginActive: catalog.activeHostPlugins,
    hostPluginInstalled: catalog.installedHostPlugins,
    unownedCount,
    plugins,
  }
}
