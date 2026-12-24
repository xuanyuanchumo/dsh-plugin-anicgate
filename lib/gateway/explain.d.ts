/**
 * v1.30：工具解释（explain）纯函数域（从 gateway/core.ts 的 explain() 拆分）。
 * 输入配置、工具池快照、会话状态、有效工作空间视图与最近一步决策，输出 ToolExplain；
 * 不读写存储、不触发策略重算。baseCandidate 的 resolveBase 计算由核心完成并传入 `baseIncluded`。
 */
import type { ToolExplain } from '../contracts.js';
import type { Config } from '../config.js';
import type { Decision, PoolSnapshot, SessionState } from '../model/types.js';
import type { WorkspaceView } from '../workspace/types.js';
export interface ToolExplainInput {
    cfg: Config;
    pool: PoolSnapshot;
    state: SessionState;
    view: WorkspaceView | null;
    decision: Decision | undefined;
    toolName: string;
    /** 工具是否在本次会话 resolveBase 的 baseSet 中（由核心按会话 universe/presetTools 预计算）。 */
    baseIncluded: boolean;
}
/** v1.30：构建工具状态解释（面板/调试用），语义与 v1.29 完全一致。 */
export declare function buildToolExplain(input: ToolExplainInput): ToolExplain;
