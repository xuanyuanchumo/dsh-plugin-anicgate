/**
 * 官方配置编辑器（`ctx.configEditor`）的可选适配器（v1.16）：
 * - 能力探测优先：旧宿主或未挂载 `dsh-config-editor` 时返回 supported=false，面板保存退化为运行时热更新；
 * - 宿主提供时以 profile patch 持久化完整配置并交由官方 Loader 校验/热重载，不在插件内私写宿主配置；
 * - 所有宿主调用均可抛错隔离，持久化失败不影响内存态配置生效，也不把宿主异常细节泄露给浏览器。
 */
export const PLUGIN_NAME = 'dsh-plugin-anicgate'

export interface ConfigPersistenceInfo {
  supported: boolean
}

export interface ConfigPersistenceResult {
  persisted: boolean
  reason?: 'unavailable' | 'failed'
}

export interface ConfigPersistenceFace {
  info(): ConfigPersistenceInfo
  persist(nextConfig: Record<string, unknown>): Promise<ConfigPersistenceResult>
}

export interface ConfigHostFace {
  get?: (name: string, strict?: boolean) => unknown
  fiber?: unknown
  configEditor?: unknown
  logger?: { warn?: (msg: string) => void }
  [key: string]: unknown
}

interface EditorEntry {
  options?: { id?: unknown; name?: unknown }
}

interface ConfigEditorLike {
  entries?: () => unknown
  edit?: (
    entry: unknown,
    change: (
      current: Record<string, unknown>,
      inherited: Record<string, unknown>,
    ) => Record<string, unknown>,
  ) => unknown
}

interface ResolvedTarget {
  editor: ConfigEditorLike
  entry: unknown
}

function editorOf(host: ConfigHostFace): ConfigEditorLike | undefined {
  let svc: unknown
  try {
    svc = typeof host.get === 'function' ? host.get('configEditor', false) : undefined
  } catch {
    svc = undefined
  }
  if ((typeof svc !== 'object' || svc === null) && host.configEditor) svc = host.configEditor
  return typeof svc === 'object' && svc !== null ? (svc as ConfigEditorLike) : undefined
}

function entryOf(host: ConfigHostFace, editor: ConfigEditorLike): unknown {
  if (typeof editor.entries !== 'function') return null
  let list: unknown
  try {
    list = editor.entries()
  } catch {
    return null
  }
  if (!Array.isArray(list)) return null
  const own = (host.fiber as { entry?: unknown } | undefined)?.entry
  if (own !== undefined && list.includes(own)) return own
  const named = list.filter((item) => {
    const options = (item as EditorEntry | null | undefined)?.options
    return options?.name === PLUGIN_NAME || options?.id === PLUGIN_NAME
  })
  // 同名多实例无法唯一确定条目：不猜测，按宿主不支持持久化处理
  return named.length === 1 ? named[0] : null
}

function resolveTarget(host: ConfigHostFace): ResolvedTarget | null {
  const editor = editorOf(host)
  if (!editor || typeof editor.edit !== 'function') return null
  const entry = entryOf(host, editor)
  if (entry === null) return null
  return { editor, entry }
}

function clonePlain(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>
}

/** 创建宿主配置持久化适配器；返回对象可安全传给面板桥。 */
export function createHostConfigPersistence(host: ConfigHostFace): ConfigPersistenceFace {
  let tail: Promise<void> = Promise.resolve()

  const persistOne = async (
    nextConfig: Record<string, unknown>,
  ): Promise<ConfigPersistenceResult> => {
    const target = resolveTarget(host)
    if (!target) return { persisted: false, reason: 'unavailable' }
    let raw: Record<string, unknown>
    try {
      raw = clonePlain(nextConfig)
    } catch {
      return { persisted: false, reason: 'failed' }
    }
    try {
      await target.editor.edit?.(target.entry, () => raw)
      return { persisted: true }
    } catch (err) {
      try {
        const name = (err as { name?: unknown } | null)?.name
        host.logger?.warn?.(
          `[dsh-plugin-anicgate] config persistence failed: ${typeof name === 'string' ? name.slice(0, 48) : 'Error'}`,
        )
      } catch {
        // 日志失败忽略
      }
      return { persisted: false, reason: 'failed' }
    }
  }

  return {
    info() {
      return { supported: resolveTarget(host) !== null }
    },
    persist(nextConfig) {
      // 串行化：避免并发保存触发官方 Loader 热重载交叉冲突
      const run = tail.then(() => persistOne(nextConfig))
      tail = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    },
  }
}
