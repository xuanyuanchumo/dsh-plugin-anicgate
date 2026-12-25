/**
 * v1.17：DSH 工具作用域采集与插件归属推断。
 * v1.19：移除内置静态工具归属表，改由宿主插件目录 + 运行时只读证据动态归属。
 *
 * 背景（DSH 0.3.0-rc.4 实证）：
 * - 根 `ctx.tools.getAll()` 只看到全局层工具（gateway_status 等）；
 * - 预设在独立 scope 中挂载内置工具插件，需经官方 `agentPresets.list()` +
 *   `agentPresets.acquireScope(id)` 取得 ScopeKey 后读取 `tools.getAll(scope.key)`；
 * - 每 Agent 提供者（web/office/team 等）通过 `AgentToolRegistry.set(agent, names)` 暴露，
 *   因此同时合并活跃 Agent 视角 `tools.getAll(agent)`；
 * - `ToolDefinition` 本身无 pluginId 字段；v1.19 不再内置“工具名 → 插件包”表，
 *   仅对宿主显式 `def.pluginId`、运行时证据与宿主插件清单包名做动态推导，
 *   无法可靠判定时保持 `pluginId = null`（工具池展示为“未归属”）。
 *
 * 所有读取均只读；单个 scope 失败只计数不抛错，保留其他 scope 的结果。
 */
import type { HostToolDef } from '../pool/pool.js'
import type { ToolsScopeFace } from './adapter.js'
import {
  resolveHostToolOwners,
  type CatalogOwnerHint,
  type HostOwnershipSources,
} from './plugin-owners.js'

export interface AgentPresetsFace {
  list?: () => Promise<readonly unknown[]>
  acquireScope?: (id?: string) => Promise<{ key: unknown } & AsyncDisposable>
  /** v1.22：实时 Agent 绑定的预设 id（dsh-agent-preset-registry#composedPreset）。 */
  composedPreset?: (ctx?: unknown) => string | undefined | null
  /** v1.22：会话日志记录的预设 id（dsh-agent-preset-registry#presetForSession）。 */
  presetForSession?: (session?: unknown) => string | null | undefined
}

export interface HostToolScopeSources {
  tools?: ToolsScopeFace
  agentPresets?: AgentPresetsFace | null
  /** 当前活跃 Agent 对象（可直接作为 tools.getAll(agent) 的 ScopeKey）。 */
  agents?: () => readonly unknown[]
  /** v1.18：可选宿主 loader/registry，用于推导工具归属。 */
  ownership?: HostOwnershipSources | null
  /** v1.19：宿主插件目录提示（含仅存在于 preset/清单中的插件包名）。 */
  catalog?: readonly CatalogOwnerHint[] | null
  /** v1.36：本插件自注册工具名 → 自身插件 ID（不依赖 exported apply 源码字面量证据）。 */
  internalOwners?: Readonly<Record<string, string>> | null
}

const MAX_PRESET_SCOPES = 64

export interface CollectedHostTools {
  defs: HostToolDef[]
  /** 成功读取的 scope 数（根 + 预设 + 活跃 Agent）。 */
  scopes: number
  /** 读取失败的 scope 数（TOOL_REGISTRY_UNAVAILABLE 等，不使整次采集失败）。 */
  failedScopes: number
  /** 尝试的预设数量。 */
  presetCount: number
  /** v1.22：每个预设作用域直接可见的工具名（id → names；用于会话预设感知与状态投影）。 */
  presetTools: Record<string, string[]>
  /** v1.22：根作用域（全局插件）工具名；对所有 Agent 作用域可见，纳入会话预设工作集。 */
  rootTools: string[]
}

/** 推断工具显式归属插件；显式 pluginId 优先，未显式声明时返回 null（等待动态归属）。 */
export function inferToolPluginId(def: HostToolDef): string | null {
  if (typeof def.pluginId === 'string') {
    const explicit = def.pluginId.trim()
    if (explicit.length > 0) return explicit.slice(0, 128)
  }
  return null
}

/** 纯转换：宿主 ToolDefinition[] → 池 HostToolDef[]（v1.19 不再做静态目录推断）。 */
export function parseHostToolDefs(list: readonly unknown[]): HostToolDef[] {
  const allNames: string[] = []
  for (const item of list) {
    if (typeof item === 'object' && item !== null) {
      const n = (item as { name?: unknown }).name
      if (typeof n === 'string') allNames.push(n)
    }
  }
  const defs: HostToolDef[] = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const t = item as Record<string, unknown>
    if (typeof t.name !== 'string') continue
    const def: HostToolDef = { name: t.name, parameters: t.parameters ?? {} }
    if (typeof t.description === 'string') def.description = t.description
    if (Array.isArray(t.tags)) def.tags = t.tags.filter((x): x is string => typeof x === 'string')
    if (typeof t.pluginId === 'string' && t.pluginId.trim().length > 0) {
      def.pluginId = t.pluginId.trim().slice(0, 128)
      def.explicitPluginId = def.pluginId
    }
    // v1.8：观测宿主 dsh-tools 0.3+ 的 guidance / deferLoading（只读容错，旧宿主缺字段不报错）
    if (t.deferLoading === true) def.deferLoading = true
    if (t.guidance !== undefined && t.guidance !== null) {
      const g = t.guidance as
        | { text?: unknown }
        | string
        | ((available: readonly string[]) => unknown)
      const textSrc: unknown =
        typeof g === 'string' || typeof g === 'function'
          ? g
          : g !== null && typeof g === 'object'
            ? g.text
            : undefined
      if (typeof textSrc === 'string') {
        def.guidance = textSrc.slice(0, 8000)
      } else if (typeof textSrc === 'function') {
        try {
          const out = (textSrc as (available: readonly string[]) => unknown)(allNames)
          if (typeof out === 'string') def.guidance = out.slice(0, 8000)
          else def.guidanceUnreadable = true
        } catch {
          def.guidanceUnreadable = true
        }
      } else {
        def.guidanceUnreadable = true
      }
    }
    def.pluginId = inferToolPluginId(def)
    defs.push(def)
  }
  return defs
}

/** 读取单个作用域（undefined=根；ScopeKey/Agent=对应作用域）的工具。 */
export function readHostToolScope(
  tools: ToolsScopeFace | undefined,
  scope?: unknown,
): HostToolDef[] {
  if (!tools || typeof tools.getAll !== 'function') return []
  const list = tools.getAll(scope)
  if (!Array.isArray(list)) return []
  return parseHostToolDefs(list)
}

/** 同步读取根作用域（向后兼容测试/旧宿主）；吞掉 TOOL_REGISTRY_UNAVAILABLE 返回空。 */
export function readHostToolDefs(
  tools: ToolsScopeFace | undefined,
  scope?: unknown,
): HostToolDef[] {
  try {
    return readHostToolScope(tools, scope)
  } catch {
    return []
  }
}

/**
 * 合并采集：根作用域 ∪ 每个可用预设作用域 ∪ 活跃 Agent 作用域。
 * 同名工具保留首次出现（显式/根优先），避免跨预设重复计数。
 */
export async function collectHostToolDefs(
  sources: HostToolScopeSources,
): Promise<CollectedHostTools> {
  const tools = sources.tools
  const byName = new Map<string, HostToolDef>()
  let scopes = 0
  let failedScopes = 0
  let presetCount = 0
  const presetTools: Record<string, string[]> = {}
  let rootTools: string[] = []
  const add = (defs: readonly HostToolDef[]): void => {
    for (const def of defs) {
      if (!byName.has(def.name)) byName.set(def.name, def)
    }
  }

  if (tools && typeof tools.getAll === 'function') {
    try {
      const rootDefs = readHostToolScope(tools, undefined)
      add(rootDefs)
      rootTools = rootDefs.map((d) => d.name).slice(0, 512)
      scopes += 1
    } catch {
      failedScopes += 1
    }
  }

  const presets = sources.agentPresets
  if (
    presets &&
    typeof presets.list === 'function' &&
    typeof presets.acquireScope === 'function' &&
    tools &&
    typeof tools.getAll === 'function'
  ) {
    let rows: readonly unknown[] = []
    try {
      rows = await presets.list()
    } catch {
      failedScopes += 1
    }
    if (Array.isArray(rows)) {
      for (const raw of rows) {
        if (presetCount >= MAX_PRESET_SCOPES) break
        if (!raw || typeof raw !== 'object') continue
        const row = raw as { id?: unknown; broken?: unknown }
        if (typeof row.id !== 'string' || !PRESET_ID_RE.test(row.id)) continue
        if (typeof row.broken === 'string') continue
        presetCount += 1
        let lease: ({ key: unknown } & AsyncDisposable) | null = null
        try {
          lease = await presets.acquireScope(row.id)
          const key = lease?.key
          if (key !== undefined && key !== null) {
            const scopedDefs = readHostToolScope(tools, key)
            add(scopedDefs)
            presetTools[row.id] = scopedDefs.map((d) => d.name).slice(0, 512)
            scopes += 1
          } else {
            failedScopes += 1
          }
        } catch {
          failedScopes += 1
        } finally {
          try {
            if (lease && typeof lease[Symbol.asyncDispose] === 'function') {
              await lease[Symbol.asyncDispose]()
            }
          } catch {
            // 释放失败不影响已采集数据
          }
        }
      }
    }
  }

  if (tools && typeof tools.getAll === 'function' && typeof sources.agents === 'function') {
    let agents: readonly unknown[] = []
    try {
      agents = sources.agents()
    } catch {
      agents = []
    }
    for (const agent of agents) {
      if (!agent || typeof agent !== 'object') continue
      try {
        add(readHostToolScope(tools, agent))
        scopes += 1
      } catch {
        failedScopes += 1
      }
    }
  }

  const defs = [...byName.values()]
  const hasOwnership =
    !!sources.ownership && (!!sources.ownership.loader || !!sources.ownership.registry)
  const hasCatalog = Array.isArray(sources.catalog) && sources.catalog.length > 0
  if ((hasOwnership || hasCatalog) && defs.length > 0) {
    try {
      const unknown = defs.filter(
        (d) => !(typeof d.explicitPluginId === 'string' && d.explicitPluginId.trim().length > 0),
      )
      if (unknown.length > 0) {
        const owners = resolveHostToolOwners(
          unknown.map((d) => ({
            name: d.name,
            description: d.description,
            explicitPluginId: d.explicitPluginId ?? null,
            nameInCatalog: false,
          })),
          sources.ownership,
          sources.catalog,
        )
        for (const def of defs) {
          if (typeof def.explicitPluginId === 'string' && def.explicitPluginId.trim().length > 0)
            continue
          const owner = owners.get(def.name)
          if (owner) def.pluginId = owner.slice(0, 128)
        }
      }
    } catch {
      // 动态归属失败保留显式归属/未归属状态，不影响工具采集
    }
  }
  // v1.36：自注册内部工具归属最后强制覆盖推断结果（仍保持非显式/未纳管，inferred 语义不变）。
  const internalOwners = sources.internalOwners
  if (internalOwners && defs.length > 0) {
    for (const def of defs) {
      if (typeof def.explicitPluginId === 'string' && def.explicitPluginId.trim().length > 0)
        continue
      const owner = Object.hasOwn(internalOwners, def.name) ? internalOwners[def.name] : undefined
      if (typeof owner === 'string' && owner.trim().length > 0)
        def.pluginId = owner.trim().slice(0, 128)
    }
  }
  return { defs, scopes, failedScopes, presetCount, presetTools, rootTools }
}

const PRESET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/**
 * v1.22：解析活跃 Agent 的预设 id（只读、容错）。
 * 优先级：实时组合 `composedPreset(agent.ctx)` → 会话记录 `presetForSession(agent.session)`
 * → 常见对象字段（兼容旧宿主 / 测试替身）。
 */
export function resolveAgentPresetId(
  presets: AgentPresetsFace | null | undefined,
  agent: unknown,
): string | null {
  const clean = (v: unknown): string | null =>
    typeof v === 'string' && PRESET_ID_RE.test(v.trim()) ? v.trim() : null
  if (presets) {
    try {
      if (typeof presets.composedPreset === 'function') {
        const id = clean(presets.composedPreset((agent as { ctx?: unknown } | null)?.ctx))
        if (id) return id
      }
    } catch {
      // 继续尝试会话记录
    }
    try {
      if (typeof presets.presetForSession === 'function') {
        const id = clean(presets.presetForSession((agent as { session?: unknown } | null)?.session))
        if (id) return id
      }
    } catch {
      // 继续尝试对象字段
    }
  }
  if (!agent || typeof agent !== 'object') return null
  const a = agent as Record<string, unknown>
  const options =
    a.options && typeof a.options === 'object' ? (a.options as Record<string, unknown>) : null
  const header =
    a.session && typeof a.session === 'object'
      ? ((a.session as { header?: unknown }).header as Record<string, unknown> | undefined)
      : undefined
  for (const candidate of [
    a.agentPreset,
    a.presetId,
    options?.agentPreset,
    options?.preset,
    header?.agentPreset,
    header?.preset,
  ]) {
    const id = clean(candidate)
    if (id) return id
  }
  return null
}

/** 从宿主配置抓取可见的 agentPresets 服务（缺失返回 null）。 */
export function resolveAgentPresets(host: {
  agentPresets?: unknown
  get?: (name: string, strict?: boolean) => unknown
}): AgentPresetsFace | null {
  const usable = (svc: unknown): AgentPresetsFace | null => {
    if (!svc || typeof svc !== 'object') return null
    const face = svc as AgentPresetsFace
    // v1.23：具备官方作用域采集对（list+acquireScope）或任一预设 id 解析能力即可；仅单边函数视为不可用。
    const canCollect = typeof face.list === 'function' && typeof face.acquireScope === 'function'
    const canResolve =
      typeof face.composedPreset === 'function' || typeof face.presetForSession === 'function'
    return canCollect || canResolve ? face : null
  }
  // 先走 ctx.get；可选服务直接属性访问在部分 Cordis 版本上可能抛错，单独隔离。
  try {
    if (typeof host.get === 'function') {
      const viaGet = usable(host.get('agentPresets', false))
      if (viaGet) return viaGet
    }
  } catch {
    // 继续尝试直接属性
  }
  try {
    return usable(host.agentPresets)
  } catch {
    return null
  }
}
