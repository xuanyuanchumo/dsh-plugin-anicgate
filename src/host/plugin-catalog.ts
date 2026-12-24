import type { PoolPluginOrigin, PoolPluginPhase } from '../contracts.js'
/**
 * v1.19：从 DSH 宿主已安装插件清单动态构建工具池插件目录。
 *
 * 数据来源（全部为宿主可选官方/运行时观测面，只读、缺失即降级，不内置任何插件或工具映射）：
 * 1. `pluginInventory.list()`：当前加载的插件条目与各 Agent Preset 组合行，含本地化标题/描述/图标；
 * 2. `pluginManager.listBundles()`：已安装第三方 bundle 的版本、描述、官网/安装标记与图标；
 * 3. `loader.entries()`：旧宿主未提供 pluginInventory 时的运行时 entry 兜底。
 *
 * 安全与资源约束：
 * - 所有文本去除控制字符并截断；图标仅接受受限白名单内的 base64 image data URL 且限制体积；
 * - 记录数、preset 名称数设上限；任何字段/服务异常 fail-soft，不抛出到网关主流程；
 * - 每个异步来源带超时，避免宿主服务挂起阻塞工具池采集。
 */
import type { HostLoaderLike } from './plugin-owners.js'
import {
  DEFAULT_TIMEOUT_MS,
  applyBundles,
  applyInventorySnapshot,
  applyLoaderEntries,
  type HostPluginCatalog,
  type HostPluginCatalogRecord,
  type MutableRecord,
} from './plugin-catalog-normalize.js'
export {
  emptyHostPluginCatalog,
  readLocalizedPluginText,
  sanitizeHostPluginCatalog,
  sanitizePluginIcon,
  type HostPluginCatalog,
  type HostPluginCatalogRecord,
} from './plugin-catalog-normalize.js'

export interface HostPluginInventoryLike {
  list?: () => Promise<unknown>
}

export interface HostPluginManagerLike {
  listBundles?: (options?: unknown) => Promise<unknown>
}

export interface HostCatalogSources {
  pluginInventory?: HostPluginInventoryLike | null
  pluginManager?: HostPluginManagerLike | null
  loader?: HostLoaderLike | null
}

export interface CollectHostPluginCatalogOptions {
  timeoutMs?: number
  now?: number
}
function withDeadline<T>(load: () => Promise<T>, timeoutMs: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value: T | undefined): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => finish(undefined), timeoutMs)
    if (
      typeof timer === 'object' &&
      timer &&
      'unref' in timer &&
      typeof timer.unref === 'function'
    ) {
      timer.unref()
    }
    try {
      Promise.resolve(load()).then(finish, () => finish(undefined))
    } catch {
      finish(undefined)
    }
  })
}

/** 解析宿主可选 catalog 服务；优先 ctx.get(..., false)，兼容直接属性与旧宿主。 */
export function resolveHostCatalogSources(host: {
  get?: (name: string, strict?: boolean) => unknown
  pluginInventory?: unknown
  pluginManager?: unknown
  loader?: unknown
}): HostCatalogSources {
  const pick = <T extends object>(name: string, check: (value: unknown) => boolean): T | null => {
    try {
      if (typeof host.get === 'function') {
        const viaGet = host.get(name, false)
        if (check(viaGet)) return viaGet as T
      }
    } catch {
      // 继续尝试直接属性
    }
    try {
      const direct = (host as Record<string, unknown>)[name]
      if (check(direct)) return direct as T
    } catch {
      // 可选服务不可访问
    }
    return null
  }
  return {
    pluginInventory: pick<HostPluginInventoryLike>(
      'pluginInventory',
      (v) =>
        !!v && typeof v === 'object' && typeof (v as HostPluginInventoryLike).list === 'function',
    ),
    pluginManager: pick<HostPluginManagerLike>(
      'pluginManager',
      (v) =>
        !!v &&
        typeof v === 'object' &&
        typeof (v as HostPluginManagerLike).listBundles === 'function',
    ),
    loader: pick<HostLoaderLike>(
      'loader',
      (v) => !!v && typeof v === 'object' && typeof (v as HostLoaderLike).entries === 'function',
    ),
  }
}

/**
 * 采集宿主已安装/运行时插件目录。任何来源失败都保留其余来源，全部失败时返回空目录。
 */
export async function collectHostPluginCatalog(
  sources: HostCatalogSources | null | undefined,
  options: CollectHostPluginCatalogOptions = {},
): Promise<HostPluginCatalog> {
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS
  const capturedAt =
    typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now()
  const records = new Map<string, MutableRecord>()
  const usedSources: string[] = []

  if (!sources) {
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

  const inventoryService = sources.pluginInventory
  const managerService = sources.pluginManager
  const inventoryPromise =
    inventoryService && typeof inventoryService.list === 'function'
      ? withDeadline(() => inventoryService.list!(), timeoutMs)
      : Promise.resolve(undefined)
  const bundlesPromise =
    managerService && typeof managerService.listBundles === 'function'
      ? withDeadline(() => managerService.listBundles!({}), timeoutMs)
      : Promise.resolve(undefined)

  if (sources.loader) {
    if (applyLoaderEntries(records, sources.loader)) usedSources.push('loader')
  }

  const [snapshot, bundles] = await Promise.all([inventoryPromise, bundlesPromise])
  if (snapshot !== undefined && applyInventorySnapshot(records, snapshot)) {
    usedSources.push('pluginInventory')
  }
  // bundles 可补充已安装第三方插件的版本与描述，也可为已有记录补充元数据。
  if (bundles !== undefined && applyBundles(records, bundles)) {
    usedSources.push('bundles')
  }

  const plugins: HostPluginCatalogRecord[] = []
  let activeCount = 0
  let installedCount = 0
  for (const record of records.values()) {
    const title = record.title ?? { en: record.pluginId }
    const phases = record.phases
    let phase: PoolPluginPhase = null
    if (phases.has('active')) phase = 'active'
    else if (phases.has('failed')) phase = 'failed'
    else if (phases.has('loading')) phase = 'loading'
    else if (phases.has('pending')) phase = 'pending'
    else if (phases.has('unloading')) phase = 'unloading'

    const installed = record.bundleInstalled && !record.official
    const origin: PoolPluginOrigin = record.official
      ? 'official'
      : installed
        ? 'installed'
        : record.presetSeen
          ? 'preset'
          : 'runtime'
    // 没有显式 enabled=false 时默认启用；任一来源 active/enabled=true 时启用。
    const enabled = record.enabledTrue || !record.enabledFalseSeen
    if (phase === 'active') activeCount += 1
    if (installed) installedCount += 1
    const item: HostPluginCatalogRecord = {
      pluginId: record.pluginId,
      title,
      enabled,
      phase,
      origin,
      installed,
    }
    if (record.description) item.description = record.description
    if (record.version) item.version = record.version
    if (record.icon) item.icon = record.icon
    if (record.presets.length > 0) item.presets = record.presets
    plugins.push(item)
  }
  plugins.sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0))

  return {
    supported: usedSources.length > 0,
    sources: usedSources,
    capturedAt,
    totalHostPlugins: plugins.length,
    activeHostPlugins: activeCount,
    installedHostPlugins: installedCount,
    plugins,
  }
}
