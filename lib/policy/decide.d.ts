import { type Config } from '../config.js';
import type { Decision, PoolSnapshot, SessionState, StepContext } from '../model/types.js';
import type { WorkspaceView } from '../workspace/types.js';
export interface DecideInput {
    state: SessionState;
    pool: PoolSnapshot;
    texts: readonly string[];
    cfg: Config;
    ctx: StepContext;
}
/**
 * 纯函数步进决策（12 A5，v1.3 工作空间感知）：
 * 入 = (state, pool, texts, cfg, ctx{stepKey, now, ptc, workspaceView})；出 = Decision（无 IO、无宿主调用）。
 * 优先级：denied > scope(w) > pinned(w) > base > 解锁；收紧即时对账、放宽仅新会话由 workspaceStep 负责。
 */
export declare function decideStep(input: DecideInput): Decision;
/** 将 Decision.nextState 合并到新状态对象（不修改入参）。 */
export declare function applyDecision(state: SessionState, decision: Decision): SessionState;
export type { WorkspaceView };
