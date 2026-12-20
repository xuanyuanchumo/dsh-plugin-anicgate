import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
export interface BaseResult {
    /** 基础可用集 B（池稳定序，已排除暂不可用）。 */
    baseSet: string[];
    /** 基础候选中当前不可用的工具（进入 suspended，恢复后 base_restore）。 */
    suspended: string[];
    truncated: boolean;
}
/**
 * 基础可用集 B（12 A3）：`(config.baseTools ∪ {manifest.hints.baseCandidate}) ∩ P_av`，
 * 稳定序排序，截断到 `maxBaseTools`；`allowEmptyBase=false` 时退化为 `P_av` 前 `maxBaseTools` 个。
 * v1.3 起 pinned 不参与本函数：`seed = ((P(w) ∪ B) ∩ P_av) ∩ E(w)` 由 decideStep / workspace view 合成。
 */
export declare function resolveBase(pool: PoolSnapshot, cfg: Config): BaseResult;
