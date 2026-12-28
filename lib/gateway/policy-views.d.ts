/** v1.41：核心策略层的轻量投影构造（从 core-policy 拆分的纯函数域）。 */
import type { Decision } from '../model/types.js';
import type { SessionState } from '../model/types.js';
/** 手工/即时同步操作成功后构造占位决策，避免下一步重复 apply 或多记一次 active_set_changed。 */
export declare function buildResyncedDecision(state: SessionState, fingerprint: string): Decision;
