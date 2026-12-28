import { isOpenAdmission, type Config } from '../config.js'
import type { PoolSnapshot, ToolRecord } from '../model/types.js'
import { cmpStr, dedupe } from '../util/text.js'
import { effectiveBaseToolsLimit } from '../shared/limits.js'
import {
  isManualOnly,
  isProgressive,
  pickAutoBase,
  pickOfficialCoreAutoBase,
  pickPresetAutoBase,
} from '../pool/derive.js'

export interface BaseOptions {
  /**
   * v1.22：会话 Preset 真实可见工具集合（含全局内部入口）。
   * - undefined/null：不启用预设过滤（旧行为/无法解析作用域时保守降级）；
   * - ReadonlySet：显式/hint/自动常驻/动态晋升候选均须在集合内；内部入口始终保留。
   */
  universe?: ReadonlySet<string> | null
  /** v1.22：调用频率晋升的动态常驻工具，位于显式/hint 之后、自动常驻之前。 */
  promoted?: readonly string[]
  /** v1.24：显式 deactivate 的工具，本会话不再进入基础集（内部入口除外）。 */
  excluded?: ReadonlySet<string>
  /**
   * v1.29：会话 Agent Preset 包含的官方工具集（宿主映射 hostPresetTools[presetId] 或预快照回退）。
   * 在 open 准入 + progressive + `config.presetToolsetBaseEnabled` 下作为权威最小常驻集：
   * 不占 `maxBaseTools` 配额、不受 manual-only 启发式限制（预设本身即授权来源），其余工具继续动态发现/激活。
   */
  presetTools?: readonly string[] | null
}

export interface BaseResult {
  /** 基础可用集 B（内部网关工具优先，其次显式配置顺序、hint 候选、动态晋升、自动常驻；已排除暂不可用）。 */
  baseSet: string[]
  /** 基础候选中当前不可用的工具（进入 suspended，恢复后 base_restore）。 */
  suspended: string[]
  truncated: boolean
  /** v1.8：B 为空且 allowEmptyBase=false 时采用了 P_av 兜底（decideStep 记 EMPTY_BASE_FALLBACK 警告）。 */
  fallbackUsed: boolean
}

/**
 * 基础可用集 B（12 A3，v1.20 扩展，v1.22 预设感知 + 动态晋升，v1.29 预设官方工具集最小常驻）：
 * 0. 网关内部工具（pool.internalNames，如 gateway_tools/gateway_status）始终进入 base，不占 maxBaseTools 配额；
 * 0.5 v1.29：会话 Agent Preset 包含的官方工具集 `options.presetTools`（open 准入 + progressive +
 *    `presetToolsetBaseEnabled`）作为最小常驻集紧随内部入口之后：
 *    - 必须存在且已注册、在会话 universe 内、未被 deactivate；不可用者进入 `suspended`；
 *    - 预设本身即授权来源，不受 manual-only 启发式限制（如官方 `job_kill`）；仍尊重 denied/workspace
 *      （由 decideStep [2] seed 阶段处理）；
 *    - 不占 `maxBaseTools` 配额，保证宿主预设官方工具集完整加载（例如 standard 31 个 / minimal 的 `pwsh`）；
 * 1. 显式候选 `config.baseTools` 按配置顺序（去重，须存在于池；可含未纳管工具，由纳管策略另行约束）；
 * 2. hint 候选 `manifest.hints.baseCandidate === true` 仅限已纳管、`unlockPolicy !== 'manual'`、
 *    标签不含 `destructive`，按 `pluginId` 再 `name` 排序（确定性，独立于注册顺序）；
 * 3. v1.22：动态晋升 `options.promoted`（会话内调用频率达阈值的工具；排除 manual-only，受总配额约束）；
 * 4. v1.20：progressive 模式下当显式与 hint 候选均为空且 autoBaseEnabled=true 时，自动常驻
 *    只读发现类未纳管核心（标签命中 read/file、排除 write/shell/destructive，最多 6 个，确定性排序）；
 *    v1.22 起若提供 `options.universe`，仅在该会话 Preset 真实可见集合内选择；无 read/file 核心时回退
 *    最多 3 个 search/web/read 只读工具（如 chat 预设的 web_search/web_fetch）；
 *    v1.24 默认 open 准入时改为仅官方来源核心角色覆盖（read / file-search / image-read，最多 4 个），
 *    无官方核心时基础集仅内部入口，不再回退第三方搜索/网页工具；legacy-cap 保留上述旧行为；
 * 5. 合并去重后逐个判定可用性：不可用 → `suspended`；可用且未超过动态基础配额（v1.41：`effectiveBaseToolsLimit`，
 *    配置 `maxBaseTools` 为软下限并至少容纳全部显式 `baseTools`，0 仍表示关闭非内部基础注入，不含内部工具）→ `baseSet`；超过 → `truncated`；
 * 6. 无用户/hint/auto/晋升基础工具且 `allowEmptyBase=false` 时退化为池序前同样动态配额个（同样受 universe 约束）；
 * 本函数不处理 pinned：`seed = ((P(w) ∪ B) ∩ P_av) ∩ E(w)` 由 decideStep / workspace view 合成。
 */
export function resolveBase(
  pool: PoolSnapshot,
  cfg: Config,
  options: BaseOptions = {},
): BaseResult {
  const universe = options.universe ?? null
  const excluded = options.excluded ?? new Set<string>()
  const openAdmission = isOpenAdmission(cfg)
  const internal = dedupe(pool.internalNames ?? []).filter((n) => pool.byName.has(n))
  const internalSet = new Set(internal)
  const inUniverse = (name: string): boolean =>
    (universe === null || universe.has(name) || internalSet.has(name)) &&
    (!excluded.has(name) || internalSet.has(name))
  // v1.29：预设官方工具集最小常驻层（open + progressive + 开关开启时生效；legacy-cap 保持旧行为）。
  const presetCandidates: string[] = []
  const presetSet = new Set<string>()
  if (
    cfg.presetToolsetBaseEnabled !== false &&
    openAdmission &&
    isProgressive(cfg) &&
    options.presetTools &&
    options.presetTools.length > 0
  ) {
    for (const name of options.presetTools) {
      if (typeof name !== 'string' || name.length === 0) continue
      if (internalSet.has(name) || presetSet.has(name)) continue
      if (!inUniverse(name)) continue
      const rec = pool.byName.get(name)
      if (!rec || !rec.registered) continue
      presetSet.add(name)
      presetCandidates.push(name)
    }
  }
  const explicit = dedupe(cfg.baseTools).filter(
    (n) => pool.byName.has(n) && !internalSet.has(n) && inUniverse(n),
  )
  const explicitSet = new Set(explicit)
  // v1.41：配额上限自动扩展——至少容纳用户显式 baseTools，避免默认 24 截断后续添加的高频工具。
  const baseLimit = effectiveBaseToolsLimit(cfg.maxBaseTools, explicit.length)
  const hinted: ToolRecord[] = pool.all
    .filter(
      (rec) =>
        !internalSet.has(rec.name) &&
        !explicitSet.has(rec.name) &&
        inUniverse(rec.name) &&
        rec.registered &&
        rec.manifestStatus === 'managed' &&
        rec.manifest?.hints?.baseCandidate === true &&
        rec.manifest?.hints?.unlockPolicy !== 'manual' &&
        !rec.tags.includes('destructive'),
    )
    .sort((a, b) => cmpStr(a.pluginId ?? '', b.pluginId ?? '') || cmpStr(a.name, b.name))
  const hintedSet = new Set(hinted.map((r) => r.name))
  const promoted: string[] = []
  // v1.24：开放准入下激活不受容量限制，频率晋升常驻不再必要；仅在 legacy-cap 保留旧行为。
  if (!openAdmission) {
    for (const name of dedupe(options.promoted ?? [])) {
      if (internalSet.has(name) || explicitSet.has(name) || hintedSet.has(name)) continue
      if (!inUniverse(name)) continue
      const rec = pool.byName.get(name)
      if (!rec || !rec.registered || !isProgressive(cfg)) continue
      if (isManualOnly(rec, cfg)) continue
      promoted.push(name)
    }
  }
  let autoBase: string[] = []
  if (explicit.length === 0 && hinted.length === 0 && isProgressive(cfg) && cfg.autoBaseEnabled) {
    autoBase = (
      openAdmission
        ? pickOfficialCoreAutoBase(pool.all, universe, true, true)
        : universe === null
          ? pickAutoBase(pool.all, true, true)
          : pickPresetAutoBase(pool.all, universe, true, true)
    ).filter((name) => {
      const rec = pool.byName.get(name)
      return rec !== undefined && !isManualOnly(rec, cfg)
    })
  }
  const ordered = dedupe([
    ...internal,
    ...presetCandidates,
    ...explicit,
    ...hinted.map((r) => r.name),
    ...promoted,
    ...autoBase,
  ])
  const baseSet: string[] = []
  const suspended: string[] = []
  let truncated = false
  let userBaseCount = 0
  for (const name of ordered) {
    const rec = pool.byName.get(name)
    if (!rec) continue
    if (rec.availability !== null && !rec.availability.available) {
      suspended.push(name)
      continue
    }
    if (internalSet.has(name)) {
      // 网关内部入口工具始终常驻（生命周期由 index.ts 管理），不占 maxBaseTools 配额
      baseSet.push(name)
      continue
    }
    if (presetSet.has(name)) {
      // v1.29：预设官方工具集完整加载，不占 maxBaseTools 配额、永不截断（宿主机映射已限 512）
      baseSet.push(name)
      continue
    }
    if (userBaseCount >= baseLimit) {
      truncated = true
      continue
    }
    baseSet.push(name)
    userBaseCount += 1
  }
  let fallbackUsed = false
  if (baseSet.every((n) => internalSet.has(n)) && !cfg.allowEmptyBase) {
    for (const name of pool.names) {
      if (userBaseCount >= baseLimit) break
      if (baseSet.includes(name) || internalSet.has(name) || !inUniverse(name)) continue
      const rec = pool.byName.get(name)
      // progressive：手动解锁类（含高危未纳管）不得因 allowEmptyBase=false 兜底被被动暴露
      if (rec !== undefined && isManualOnly(rec, cfg)) continue
      if (pool.availableNames.has(name)) {
        baseSet.push(name)
        userBaseCount += 1
      }
    }
    fallbackUsed = userBaseCount > 0
  }
  suspended.sort(cmpStr)
  return { baseSet, suspended, truncated, fallbackUsed }
}
