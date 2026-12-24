/**
 * v1.33：工作空间使用统计纯模型域（从 workspace/usage.ts 拆分）。
 * 承载日键/哈希键/抑制退避计算、自动拉取资格判定（11 §7.4 elig）、建议与结果类型、
 * 持久化行清洗（UsageRow/UsageDays）；不触碰文件系统与计时器。
 */
import type { WorkspaceProfile } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
import type { WorkspaceView } from './types.js';
export declare const DAY_MS = 86400000;
export declare const MAX_SESSIONS_PER_DAY = 512;
export declare const MAX_TOOLS_PER_WORKSPACE_DAY = 2000;
export declare const MAX_WORKSPACES_PER_DAY = 1024;
export declare const MAX_SUGGESTIONS = 128;
export declare const MAX_STRIKES = 8;
export declare function dayKey(now: number): string;
export declare function hashKey(key: string): string;
/** 会话哈希：只落不可逆前缀，用于跨会话去重计数（不暴露 agent/session id）。 */
export declare function sessionHash(agentId: string): string;
export declare function nextSuppress(prevStrikes: number, now: number, cooldownDays: number): {
    strikes: number;
    until: number;
};
export interface AutoPullEligibility {
    eligible: boolean;
    reason?: 'not-managed' | 'manual-policy' | 'destructive' | 'out-of-scope' | 'pinned' | 'suppressed' | 'auto-disabled' | 'unavailable';
}
/** 自动拉取资格判定（11 §7.4 elig()）。 */
export declare function eligibilityForAutoPull(name: string, view: WorkspaceView, prof: WorkspaceProfile, pool: PoolSnapshot, cfg: Config, now: number): AutoPullEligibility;
export interface SuggestionUpdate {
    tool: string;
    calls: number;
    sessions: number;
}
export interface AutoPullOutcome {
    /** 新增建议（仅 suggest 模式）；auto 模式恒为空数组。 */
    suggestions: SuggestionUpdate[];
    promote: string | null;
    /** v1.10：已有建议的窗口计数刷新（仅在非空时出现，保持旧返回值深比较兼容）。 */
    refreshed?: SuggestionUpdate[];
    /** v1.10：前提失效（工具删除/范围收紧/denied/pinned/manual/suppressed/低于阈值）被移除的建议。 */
    pruned?: string[];
}
export interface UsageRow {
    calls: number;
    sessions: string[];
}
/** day → workspaceKeyHash → tool → row（v2：按工作空间隔离统计，避免跨空间污染自动拉取与面板窗口）。 */
export type UsageDays = Record<string, Record<string, Record<string, UsageRow>>>;
export declare function sanitizeRow(row: unknown): UsageRow | null;
/**
 * 使用统计与自动拉取（12 A15）：
 * - 按工作空间哈希隔离；会话结束（agent/disposed）后评估，窗口内 calls/sessions 达阈值且 elig() 通过
 * - `suggest`：写入 profile.suggestions；`auto`：建议提升一个（受 maxPerWeek 与 maxPinnedTools 限制）
 * - `workspace-usage.json` best-effort：损坏直接重建，不影响策略；v1 旧文件仅继承 promotions（v1 日计数无空间归属）
 */
