/**
 * v1.30：会话预设作用域纯函数域（从 gateway/core.ts 拆分）。
 * 负责预设感知激活判定、预设官方工具集解析（v1.29）、PTC 投影判定（v1.23）与会话 universe 推导（v1.22）。
 * 全部为无副作用的纯函数：输入会话运行时快照与宿主作用域快照，输出派生结果；不读写存储、不发射指标/审计。
 */
import type { Config } from '../config.js'
import { isOpenAdmission } from '../config.js'
import { isProgressive } from '../pool/derive.js'
import { dedupe } from '../util/text.js'

/** 宿主预设感知来源（由网关核心维护的宿主作用域快照）。 */
export interface PresetScopeSources {
  presetAwareEnabled: boolean
  hasPresetResolver: boolean
  hostPresetTools: Readonly<Record<string, readonly string[]>>
  hostRootTools: ReadonlySet<string>
  internalNames: readonly string[]
}

/** 单个会话的预设作用域运行时快照（SessionRuntime 的结构子集）。 */
export interface PresetScopeSession {
  presetId: string | null
  universeKnown: boolean
  presetScopeNames: ReadonlySet<string> | null
  hostExemptNames: ReadonlySet<string>
  ptcBypass: boolean
}

/** v1.22：宿主是否具备预设感知条件（注入了 preset 解析器或已有预设作用域映射）。 */
export function isPresetAwareActive(sources: PresetScopeSources): boolean {
  return (
    sources.presetAwareEnabled &&
    (sources.hasPresetResolver || Object.keys(sources.hostPresetTools).length > 0)
  )
}

/** v1.29：当前配置下是否启用「预设官方工具集作为最小常驻集」（open 准入 + progressive + 开关开启）。 */
export function isPresetToolsetBaseEnabled(cfg: Config): boolean {
  return (
    cfg.presetToolsetBaseEnabled !== false &&
    cfg.presetAwareEnabled &&
    isProgressive(cfg) &&
    isOpenAdmission(cfg)
  )
}

/**
 * v1.29：会话 Agent Preset 包含的官方工具集（最小常驻集锚点）。
 * - 优先取宿主采集的预设映射 `hostPresetTools[presetId]`；
 *   v1.29 修订（G-15）：真实宿主 `acquireScope(presetId)` 的作用域会同时返回根级插件工具（第三方/社区插件、网关内部入口等），
 *   因此必须剔除内部入口与根作用域 `hostRootTools`，只保留预设自身包含的官方工具集；
 * - 映射缺失但根作用域已知时，用「首次 restrict 前快照 − 根作用域 − 宿主豁免 − 内部入口」近似预设专属工具；
 * - 根作用域尚未采集（hostRootTools 为空）时保守返回空，避免把根级第三方插件工具误并入最小常驻集；
 *   随后 `setHostPresetTools` 会为首步前会话触发重预置补全。
 */
export function derivePresetToolset(
  session: PresetScopeSession,
  sources: PresetScopeSources,
): string[] {
  if (!isPresetAwareActive(sources)) return []
  const internal = new Set(sources.internalNames)
  const mapped = session.presetId ? sources.hostPresetTools[session.presetId] : undefined
  if (mapped !== undefined) {
    return dedupe(mapped.filter((n) => !internal.has(n) && !sources.hostRootTools.has(n)))
  }
  if (
    sources.hostRootTools.size > 0 &&
    session.universeKnown &&
    session.presetScopeNames !== null
  ) {
    const out: string[] = []
    for (const n of session.presetScopeNames) {
      if (internal.has(n) || sources.hostRootTools.has(n) || session.hostExemptNames.has(n))
        continue
      out.push(n)
    }
    return dedupe(out)
  }
  return []
}

/**
 * v1.23：判定会话是否为 PTC 投影（预设专属工具仅 `run_code` 程序入口）。
 * 只统计预设专属工具（排除内部入口、根作用域与宿主豁免工具），避免真实宿主同时存在的
 * `team_task_*` 根工具导致投影误判；优先使用宿主采集的预设映射，缺失时回退到预快照。
 * 关闭预设感知但会话已进入 PTC 直通时保持直通，避免热切配置误裁剪 run_code。
 */
export function isPtcProjectionModel(
  session: PresetScopeSession,
  sources: PresetScopeSources,
): boolean {
  if (!isPresetAwareActive(sources)) return session.ptcBypass
  const internal = new Set(sources.internalNames)
  const excluded = (n: string): boolean => internal.has(n) || sources.hostRootTools.has(n)
  const mapped = session.presetId ? sources.hostPresetTools[session.presetId] : undefined
  let candidates: string[]
  if (mapped !== undefined && mapped.length > 0) {
    candidates = mapped.filter((n) => !excluded(n))
  } else if (session.universeKnown && session.presetScopeNames !== null) {
    candidates = [...session.presetScopeNames].filter(
      (n) => !excluded(n) && !session.hostExemptNames.has(n),
    )
  } else {
    return session.ptcBypass
  }
  return candidates.length > 0 && candidates.every((n) => n === 'run_code')
}

/**
 * v1.22：计算会话预设真实作用域（供 resolveBase / 发现过滤 / 状态投影）。
 * 返回 null 表示不做预设过滤：
 * - 功能未启用或宿主未提供预设信息；
 * - PTC 投影（见 isPtcProjectionModel；v1.23 起同时进入直通模式，不施加 restrict/guard）。
 * 返回空集合表示预设确实没有任何用户工具（如未配置搜索的 chat），内部入口仍由 resolveBase 保留。
 */
export function deriveSessionUniverse(
  session: PresetScopeSession,
  sources: PresetScopeSources,
): ReadonlySet<string> | null {
  if (!isPresetAwareActive(sources)) return null
  const presetNames = session.presetId ? sources.hostPresetTools[session.presetId] : undefined
  if ((!session.universeKnown || session.presetScopeNames === null) && !presetNames) return null
  if (isPtcProjectionModel(session, sources)) return null
  const set = new Set<string>(session.presetScopeNames ?? [])
  if (presetNames) for (const n of presetNames) set.add(n)
  for (const n of sources.hostRootTools) set.add(n)
  for (const n of session.hostExemptNames) set.add(n)
  for (const n of sources.internalNames) set.add(n)
  return set
}
