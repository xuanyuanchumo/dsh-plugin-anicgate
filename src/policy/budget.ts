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
import type { Config } from '../config.js'
import type { PoolSnapshot } from '../model/types.js'
import {
  DYNAMIC_BUDGET_MIN_EXTRA_TOKENS,
  DYNAMIC_BUDGET_MIN_EXTRA_TOOLS,
} from '../shared/limits.js'

export interface EffectiveBudget {
  tools: number
  tokens: number
  dynamic: boolean
  baseTools: number
  baseTokens: number
  relaxed: boolean
}

export interface BudgetInput {
  cfg: Config
  pool: PoolSnapshot
  baseSet: readonly string[]
  ptc: boolean
}

export function tokensOfNames(pool: PoolSnapshot, names: Iterable<string>): number {
  let sum = 0
  for (const n of names) sum += pool.byName.get(n)?.tokens ?? 0
  return sum
}

export function computeEffectiveBudget(input: BudgetInput): EffectiveBudget {
  const { cfg, pool, baseSet, ptc } = input
  const baseTools = baseSet.length
  const baseTokens = tokensOfNames(pool, baseSet)
  let tools = cfg.maxActiveTools
  let tokens = cfg.maxActiveTokens
  const dynamic = cfg.dynamicBudgetEnabled
  if (dynamic) {
    const ratio = Math.min(2, Math.max(0.1, cfg.dynamicBudgetReserveRatio))
    const toolReserve = Math.max(DYNAMIC_BUDGET_MIN_EXTRA_TOOLS, Math.ceil(baseTools * ratio))
    const tokenReserve = Math.max(DYNAMIC_BUDGET_MIN_EXTRA_TOKENS, Math.ceil(baseTokens * ratio))
    tools = Math.min(cfg.maxActiveTools, Math.max(1, baseTools) + toolReserve)
    tokens = Math.min(cfg.maxActiveTokens, baseTokens + tokenReserve)
  }
  const relaxed = ptc && cfg.ptcPolicy === 'relax'
  if (relaxed) {
    tools = Math.min(200, tools * 2)
    tokens = Math.min(100000, Math.round(tokens * 1.5))
  }
  return {
    tools: Math.max(1, Math.floor(tools)),
    tokens: Math.max(1, Math.floor(tokens)),
    dynamic,
    baseTools,
    baseTokens,
    relaxed,
  }
}
