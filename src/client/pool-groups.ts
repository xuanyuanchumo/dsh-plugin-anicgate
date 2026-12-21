/** v1.17：工具池按插件归属分组（纯函数，便于单测与 UI 复用）。 */
import type { PoolEntry } from './types.js'

export const UNOWNED_GROUP_KEY = '__unowned__'

export interface PoolGroup {
  key: string
  pluginId: string | null
  entries: PoolEntry[]
  counts: Record<PoolEntry['state'], number>
  availableCount: number
  managedCount: number
}

function cmpName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** 按 pluginId 分组；空 pluginId 归入未归属组并排在最后，组内与组间按名称稳定排序。 */
export function buildPoolGroups(entries: readonly PoolEntry[]): PoolGroup[] {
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
