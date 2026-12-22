/** v1.17：工具池按插件归属分组（纯函数，便于单测与 UI 复用）。 */
import type { PoolEntry, PoolPluginInfo } from './types.js'

export const UNOWNED_GROUP_KEY = '__unowned__'

export interface PoolGroup {
  key: string
  pluginId: string | null
  /** v1.19：来自宿主插件目录的展示元数据（旧宿主/未归属组为 undefined）。 */
  plugin?: PoolPluginInfo
  entries: PoolEntry[]
  counts: Record<PoolEntry['state'], number>
  availableCount: number
  managedCount: number
}

export type PoolPluginLookup = ReadonlyMap<string, PoolPluginInfo> | readonly PoolPluginInfo[]

function cmpName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function toPluginMap(input?: PoolPluginLookup | null): ReadonlyMap<string, PoolPluginInfo> {
  if (!input) return new Map()
  if (input instanceof Map) return input
  const map = new Map<string, PoolPluginInfo>()
  for (const plugin of input as readonly PoolPluginInfo[]) {
    if (plugin && typeof plugin.pluginId === 'string' && plugin.pluginId.length > 0)
      map.set(plugin.pluginId, plugin)
  }
  return map
}

/** 按 pluginId 分组；空 pluginId 归入未归属组并排在最后，组内与组间按名称稳定排序。 */
export function buildPoolGroups(
  entries: readonly PoolEntry[],
  plugins?: PoolPluginLookup | null,
): PoolGroup[] {
  const pluginMap = toPluginMap(plugins)
  const map = new Map<string, PoolGroup>()
  for (const entry of entries) {
    const pluginId =
      typeof entry.pluginId === 'string' && entry.pluginId.trim().length > 0
        ? entry.pluginId.trim()
        : null
    const key = pluginId ?? UNOWNED_GROUP_KEY
    let group = map.get(key)
    if (!group) {
      group = {
        key,
        pluginId,
        entries: [],
        counts: { active: 0, suspended: 0, denied: 0, absent: 0, manual: 0 },
        availableCount: 0,
        managedCount: 0,
      }
      if (pluginId !== null) {
        const plugin = pluginMap.get(pluginId)
        if (plugin) group.plugin = plugin
      }
      map.set(key, group)
    }
    group.entries.push(entry)
    group.counts[entry.state] += 1
    if (entry.available) group.availableCount += 1
    if (entry.managed) group.managedCount += 1
  }
  const groups = [...map.values()]
  for (const g of groups) g.entries.sort((a, b) => cmpName(a.name, b.name))
  groups.sort((a, b) => {
    if (a.pluginId === null && b.pluginId === null) return 0
    if (a.pluginId === null) return 1
    if (b.pluginId === null) return -1
    return cmpName(a.pluginId, b.pluginId)
  })
  return groups
}

/** v1.19：工具池搜索/状态/插件筛选（纯函数；插件文字元数据也参与匹配）。 */
export interface PoolFilterOptions {
  /** 搜索词（大小写不敏感；空表示不限制）。 */
  q?: string
  /** 工具状态；空或非法值表示不限制。 */
  state?: string
  /** 插件筛选：空=全部；UNOWNED_GROUP_KEY=未归属；其他=pluginId。 */
  pluginKey?: string
}

export function filterPoolEntries(
  entries: readonly PoolEntry[],
  plugins: PoolPluginLookup | null | undefined,
  options: PoolFilterOptions = {},
): PoolEntry[] {
  const pluginMap = toPluginMap(plugins)
  const state = (options.state ?? '').trim()
  const pluginKey = (options.pluginKey ?? '').trim()
  const needle = (options.q ?? '').trim().toLowerCase().slice(0, 100)
  return entries.filter((entry) => {
    if (state !== '' && entry.state !== state) return false
    if (pluginKey !== '') {
      if (pluginKey === UNOWNED_GROUP_KEY) {
        if (typeof entry.pluginId === 'string' && entry.pluginId.trim().length > 0) return false
      } else if (entry.pluginId !== pluginKey) {
        return false
      }
    }
    if (needle === '') return true
    if (entry.name.toLowerCase().includes(needle)) return true
    if (typeof entry.pluginId === 'string' && entry.pluginId.toLowerCase().includes(needle))
      return true
    if (entry.tags.some((tag) => tag.toLowerCase().includes(needle))) return true
    const plugin =
      typeof entry.pluginId === 'string' ? pluginMap.get(entry.pluginId.trim()) : undefined
    if (!plugin) return false
    if (plugin.title.zh?.toLowerCase().includes(needle)) return true
    if (plugin.title.en?.toLowerCase().includes(needle)) return true
    if (plugin.description?.zh?.toLowerCase().includes(needle)) return true
    if (plugin.description?.en?.toLowerCase().includes(needle)) return true
    if (plugin.version?.toLowerCase().includes(needle)) return true
    return false
  })
}
