/**
 * v1.31：可见集与宿主回读纯函数域（从 gateway/core.ts 的 visibleSetOf / computeVisible / hostUniverseKey /
 * denyKeyOf / readHostVisibleNames 拆分）。
 * 只做集合运算与宿主快照读取，不修改会话状态、不写审计/指标；状态写入（presetScopeNames/seenHostNames）
 * 仍由 GatewayCore.computeVisible 执行，保证副作用边界与 v1.30 一致。
 */
import type { Config } from '../config.js'
import { buildDenyList } from '../host/adapter.js'
import type { PoolSnapshot, SessionState } from '../model/types.js'
import { cmpStr, dedupe } from '../util/text.js'
import type { WorkspaceView } from '../workspace/types.js'

/** 从宿主 `tools.getAll()` 返回值提取工具名（字符串或 `{ name }` 对象）；调用失败/不可读返回 null。 */
export function readHostVisibleNamesFromTools(tools: unknown): string[] | null {
  try {
    if (!tools || typeof tools !== 'object') return null
    const getAll = (tools as { getAll?: unknown }).getAll
    if (typeof getAll !== 'function') return null
    const list = (getAll as () => unknown)()
    if (!Array.isArray(list)) return null
    const names: string[] = []
    for (const item of list) {
      if (typeof item === 'string') names.push(item)
      else if (typeof item === 'object' && item !== null) {
        const n = (item as { name?: unknown }).name
        if (typeof n === 'string') names.push(n)
      }
    }
    return names
  } catch {
    return null
  }
}

/**
 * 计算会话可见基础集：activeSet ∪ 可用内部入口 ∪ pass-through 未纳管/溢出工具；
 * 最后剔除未注册（且非内部入口/溢出）的残留项。
 */
export function computeVisibleSet(
  state: SessionState,
  view: WorkspaceView | null,
  pool: PoolSnapshot,
  unmanagedPolicy: Config['unmanagedPolicy'],
): Set<string> {
  const visible = new Set<string>()
  for (const n of state.activeSet) visible.add(n)
  const custom = view !== null && view.mode === 'custom'
  // v1.20：网关内部入口工具（gateway_tools/gateway_status）优先常驻，不依赖 activeSet 预解析；
  // 即使池快照尚未包含自身注册工具也保持可见，避免注册与首个 pre-step 之间被 restrict 误隐藏。
  for (const n of pool.internalNames) {
    const rec = pool.byName.get(n)
    if (rec && rec.availability !== null && !rec.availability.available) continue
    if (custom && view && (view.denied.has(n) || !view.allowed.has(n))) continue
    if (state.denied.has(n)) continue
    visible.add(n)
  }
  const passThrough = unmanagedPolicy === 'pass-through'
  if (passThrough) {
    for (const rec of pool.all) {
      if (rec.manifestStatus === 'managed' || !rec.registered) continue
      if (rec.availability !== null && !rec.availability.available) continue
      if (custom && view && (view.denied.has(rec.name) || !view.allowed.has(rec.name))) continue
      if (state.denied.has(rec.name)) continue
      visible.add(rec.name)
    }
  }
  const overflowSet = new Set(pool.overflowNames)
  const overflowVisible = new Set<string>()
  if (passThrough) {
    // v1.8：池溢出被忽略的工具在 pass-through 下按未纳管放行（hiddenCallVerdict 允许），可见集须一致
    // v1.12：与 activeSet 解耦；被缩容淘汰但仍留在旧 activeSet 中的溢出工具不得绕过禁止/范围过滤
    for (const n of overflowSet) {
      if (state.denied.has(n)) continue
      if (custom && view && (view.denied.has(n) || !view.allowed.has(n))) continue
      overflowVisible.add(n)
      visible.add(n)
    }
  }
  // 未注册但活跃的（避免残留）：仅保留池中存在且可用的（溢出工具/内部入口按上面规则单独处理）
  for (const n of visible) {
    if (overflowSet.has(n)) {
      if (!overflowVisible.has(n)) visible.delete(n)
      continue
    }
    if (pool.internalNames.includes(n)) continue
    const rec = pool.byName.get(n)
    if (!rec || !rec.registered) visible.delete(n)
  }
  return visible
}

/** 合并池名、溢出名、宿主源名、作用域名与额外观测名（去重，保持首次出现顺序）。 */
export function mergeVisibleNames(
  pool: PoolSnapshot,
  sourceNames: readonly string[],
  scopeNames: readonly string[],
  extraSeen: Iterable<string>,
): string[] {
  return dedupe([...pool.names, ...pool.overflowNames, ...sourceNames, ...scopeNames, ...extraSeen])
}

/**
 * v1.21：progressive/deny 下把活跃 Agent 作用域工具（尚未进入池快照的预设/CUA 动态工具）补入可见集，
 * 避免 deny 名单缺项造成可见性泄漏；pass-through 同步放行未纳管项。
 */
export function addPassThroughScopeVisible(
  visible: Set<string>,
  state: SessionState,
  view: WorkspaceView | null,
  pool: PoolSnapshot,
  scopeNames: readonly string[],
): void {
  for (const n of scopeNames) {
    if (pool.internalNames.includes(n)) continue
    if (state.denied.has(n)) continue
    if (view?.denied.has(n)) continue
    if (view?.mode === 'custom' && !view.allowed.has(n)) continue
    const rec = pool.byName.get(n)
    if (rec && rec.manifestStatus === 'managed') continue
    if (rec && rec.availability !== null && !rec.availability.available) continue
    if (pool.overflowNames.includes(n)) continue
    visible.add(n)
  }
}

export interface HostUniverseKeyInput {
  pool: PoolSnapshot
  sourceNames: readonly string[]
  scopeNames: readonly string[]
  extraSeen?: ReadonlySet<string>
  exempt?: ReadonlySet<string>
}

/** 宿主全集指纹键：合并各来源名、剔除 host-exempt 后排序拼接（防豁免工具异步变化触发 restrict 回环）。 */
export function buildHostUniverseKey(input: HostUniverseKeyInput): string {
  const { pool, sourceNames, scopeNames, extraSeen, exempt } = input
  return dedupe([
    ...pool.names,
    ...pool.overflowNames,
    ...sourceNames,
    ...scopeNames,
    ...(extraSeen ? [...extraSeen] : []),
  ])
    .filter((n) => !exempt?.has(n))
    .sort(cmpStr)
    .join('\u0000')
}

/** deny 名单指纹键（稳定排序后的 NUL 拼接）。 */
export function buildDenyKey(visible: ReadonlySet<string>, allNames: readonly string[]): string {
  return buildDenyList(visible, allNames).sort(cmpStr).join('\u0000')
}
