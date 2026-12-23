/**
 * v1.22：会话有效预算模型（纯函数、无 IO）。
 *
 * 静态上限 N_max = cfg.maxActiveTools、T_max = cfg.maxActiveTokens 仍是硬边界。
 * 开启动态预算（dynamicBudgetEnabled）时，以当前基础集 B 的体量为锚点给出增长余量：
 *   N_eff = min(N_max, max(1, |B|) + max(4, ceil(|B| * r)))
 *   T_eff = min(T_max, tokens(B) + max(1200, ceil(tokens(B) * r)))
 * 其中 r = dynamicBudgetReserveRatio ∈ [0.1, 2]。基础集越大，允许的增量解锁空间越大；
 * 关闭时退化为静态预算。PTC relax（ptcPolicy='relax' 且会话为 ptc/both）在动态预算结果上再放宽：
 *   N_ptc = min(200, 2 * N_eff)，T_ptc = min(100000, floor(1.5 * T_eff))。
 */
import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
export interface EffectiveBudget {
    tools: number;
    tokens: number;
    dynamic: boolean;
    baseTools: number;
    baseTokens: number;
    relaxed: boolean;
}
export interface BudgetInput {
    cfg: Config;
    pool: PoolSnapshot;
    baseSet: readonly string[];
    ptc: boolean;
}
export declare function tokensOfNames(pool: PoolSnapshot, names: Iterable<string>): number;
export declare function computeEffectiveBudget(input: BudgetInput): EffectiveBudget;
