import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
export interface BaseResult {
    /** 基础可用集 B（显式配置顺序优先，其次 hint 候选中按 plugin.id→name 排序；已排除暂不可用）。 */
    baseSet: string[];
    /** 基础候选中当前不可用的工具（进入 suspended，恢复后 base_restore）。 */
    suspended: string[];
    truncated: boolean;
    /** v1.8：B 为空且 allowEmptyBase=false 时采用了 P_av 兜底（decideStep 记 EMPTY_BASE_FALLBACK 警告）。 */
    fallbackUsed: boolean;
}
/**
 * 基础可用集 B（12 A3，v1.8 校准）：
 * 1. 显式候选 `config.baseTools` 按配置顺序（去重，须存在于池；可含未纳管工具，由纳管策略另行约束）；
 * 2. hint 候选 `manifest.hints.baseCandidate === true` 仅限已纳管、`unlockPolicy !== 'manual'`、
 *    标签不含 `destructive`，按 `pluginId` 再 `name` 排序（确定性，独立于注册顺序）；
 * 3. 合并去重后逐个判定可用性：不可用 → `suspended`；可用且未超过 `maxBaseTools` → `baseSet`；超过 → `truncated`；
 * 4. `baseSet` 为空且 `allowEmptyBase=false` 时退化为 `P_av` 池序前 `maxBaseTools` 个并置 `fallbackUsed`。
 * 本函数不处理 pinned：`seed = ((P(w) ∪ B) ∩ P_av) ∩ E(w)` 由 decideStep / workspace view 合成。
 */
export declare function resolveBase(pool: PoolSnapshot, cfg: Config): BaseResult;
