/**
 * v1.41：隐藏调用反馈即时放行纯函数域（从 core-policy 拆分，保持单文件 ≤500 行与职责内聚）。
 * 只做「是否可立即放行」判定与状态迁移，不直接调用宿主 restrict、审计或持久化。
 */
import type { Config } from '../config.js';
import type { PoolSnapshot, SessionState } from '../model/types.js';
import type { WorkspaceView } from '../workspace/types.js';
export interface FeedbackPromoteInput {
    cfg: Config;
    pool: PoolSnapshot;
    state: SessionState;
    toolName: string;
    view: WorkspaceView | null;
    inUniverse: boolean;
}
export declare function canPromoteFeedbackNow(input: FeedbackPromoteInput): boolean;
export declare function markFeedbackActivated(state: SessionState, toolName: string): void;
