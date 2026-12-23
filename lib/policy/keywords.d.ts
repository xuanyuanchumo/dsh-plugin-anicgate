import type { Blocked } from '../contracts.js';
import type { Config } from '../config.js';
import type { Candidate, PoolSnapshot } from '../model/types.js';
export { normalizeText, termHit } from '../shared/text-match.js';
/** 提取显式工具名（反引号或“使用/调用/use/call”动词短语；保留大小写不敏感的索引）。 */
export declare function extractExplicitNames(texts: readonly string[]): string[];
export interface ScoreOptions {
    allowed: ReadonlySet<string> | null;
    /** 会话级用户禁用集（state.denied） */
    denied: ReadonlySet<string>;
    /** 工作空间硬禁止集 denied(w)（v1.4 独立传入，保证 USER_DENIED 与 WORKSPACE_DENIED 不混淆） */
    workspaceDenied?: ReadonlySet<string>;
    active: ReadonlySet<string>;
    suspended: ReadonlySet<string>;
    workspaceCustom: boolean;
    /** v1.23：会话预设作用域；提供时作用域外工具不参与候选评分/解锁/阻塞提示。 */
    presetUniverse?: ReadonlySet<string> | null;
}
export interface ScoreResult {
    candidates: Candidate[];
    blocked: Blocked[];
    manualOnly: string[];
    explicit: string[];
}
/**
 * 规则+关键词打分（12 A4）：候选评分 `score = min(1, 1 - Π(1 - w_i))`，不依赖词频饱和。
 * 仅返回分数 > 0 的候选；`eligible=false` 的候选保留以给出可解释的 blocked 原因。
 */
export declare function scoreCandidates(pool: PoolSnapshot, cfg: Config, texts: readonly string[], opts: ScoreOptions): ScoreResult;
