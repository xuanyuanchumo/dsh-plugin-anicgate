/**
 * v1.38/v1.39：会话级最小工具集求解纯函数域。
 *
 * 继承默认：不启用会话覆盖时的 resolveBase 结果（含内部入口；工作空间策略另行叠加）。
 * 自定义（delta）：mode='custom' 时在继承默认上做 remove/add：
 *   B_eff = ((B_inherit ∪ Added) \ (Removed \ Internal)) ∩ E(w) \ Deny(w) \ unavailable
 * 不变量：
 *   - Internal 永不可移除/不可被覆盖；
 *   - Added 必须位于会话预设可见域、工作空间允许范围、未被工作空间禁止且可用；
 *   - Removed 只能作用于继承默认或工作空间常驻中的非内部工具（可让本会话不再常驻）；
 *   - 冲突不进入生效集，并在 conflicts/tools 中显式反馈。
 */
import type { SessionToolItem, SessionToolsetEffective, SessionToolsetInherited, SessionToolsetOverrideView } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
import type { WorkspaceView } from '../workspace/types.js';
export interface SessionToolsetSolveInput {
    presetId: string | null;
    presetKnown: boolean;
    presetTools: readonly string[];
    universe: ReadonlySet<string> | null;
    view: WorkspaceView | null;
    pool: PoolSnapshot;
    cfg: Config;
    override: SessionToolsetOverrideView;
    baseActive: boolean;
}
export interface SessionToolsetSolution {
    inherited: SessionToolsetInherited;
    effective: SessionToolsetEffective;
    tools: SessionToolItem[];
    inheritedCount: number;
    effectiveCount: number;
    conflictCount: number;
}
/** 计算继承默认最小工具集（不应用会话覆盖；应用预设可见域与可用性）。 */
export declare function solveInheritedToolset(input: {
    presetKnown: boolean;
    presetTools: readonly string[];
    universe: ReadonlySet<string> | null;
    view: WorkspaceView | null;
    pool: PoolSnapshot;
    cfg: Config;
    baseActive: boolean;
    presetId: string | null;
}): SessionToolsetInherited;
/**
 * 合成生效最小工具集与逐工具清单。
 * 输入继承默认（已由 solveInheritedToolset 计算）与会话覆盖视图。
 */
export declare function solveSessionToolset(input: SessionToolsetSolveInput & {
    inherited: SessionToolsetInherited;
}): SessionToolsetSolution;
