import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
export interface BaseResult {
    /** 基础可用集 B（内部网关工具优先，其次显式配置顺序、hint 候选、progressive 自动常驻；已排除暂不可用）。 */
    baseSet: string[];
    /** 基础候选中当前不可用的工具（进入 suspended，恢复后 base_restore）。 */
    suspended: string[];
    truncated: boolean;
    /** v1.8：B 为空且 allowEmptyBase=false 时采用了 P_av 兜底（decideStep 记 EMPTY_BASE_FALLBACK 警告）。 */
    fallbackUsed: boolean;
}
/**
 * 基础可用集 B（12 A3，v1.20 扩展）：
 * 0. 网关内部工具（pool.internalNames，如 gateway_tools/gateway_status）始终进入 base，不占 maxBaseTools 配额；
 * 1. 显式候选 `config.baseTools` 按配置顺序（去重，须存在于池；可含未纳管工具，由纳管策略另行约束）；
 * 2. hint 候选 `manifest.hints.baseCandidate === true` 仅限已纳管、`unlockPolicy !== 'manual'`、
 *    标签不含 `destructive`，按 `pluginId` 再 `name` 排序（确定性，独立于注册顺序）；
 * 3. v1.20：progressive 模式下当显式与 hint 候选均为空且 autoBaseEnabled=true 时，自动常驻
 *    只读发现类未纳管核心（标签命中 read/file、排除 write/shell/destructive，最多 6 个，确定性排序）；
 * 4. 合并去重后逐个判定可用性：不可用 → `suspended`；可用且未超过 `maxBaseTools`（不含内部工具）→ `baseSet`；超过 → `truncated`；
 * 5. 无用户/hint/auto 基础工具且 `allowEmptyBase=false` 时退化为 `P_av` 池序前 `maxBaseTools` 个并置 `fallbackUsed`。
 * 本函数不处理 pinned：`seed = ((P(w) ∪ B) ∩ P_av) ∩ E(w)` 由 decideStep / workspace view 合成。
 */
export declare function resolveBase(pool: PoolSnapshot, cfg: Config): BaseResult;
