import type { WorkspaceProfile } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
import type { WorkspaceView } from './types.js';
import type { UsageWindowRow } from './view.js';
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
/**
 * 使用统计与自动拉取（12 A15）：
 * - 按工作空间哈希隔离；会话结束（agent/disposed）后评估，窗口内 calls/sessions 达阈值且 elig() 通过
 * - `suggest`：写入 profile.suggestions；`auto`：建议提升一个（受 maxPerWeek 与 maxPinnedTools 限制）
 * - `workspace-usage.json` best-effort：损坏直接重建，不影响策略；v1 旧文件仅继承 promotions（v1 日计数无空间归属）
 */
export declare class WorkspaceUsageTracker {
    private readonly dataDir;
    private days;
    private promotions;
    private dirty;
    private saveChain;
    constructor(dataDir: () => string);
    load(): Promise<void>;
    /**
     * 记录一次工具调用（pre-execute 放行分支调用）。
     * @param workspaceHash 工作空间 key 哈希（由 hashKey(profile.key) 得到）
     * @param sessionHash 会话哈希（不可逆，仅用于当日会话去重）
     */
    recordUsage(workspaceHash: string, sessionHash: string, tool: string, now: number): void;
    /** 统计窗口（过去 windowDays 个自然日；含今日）；v1.9 修正 off-by-one（旧实现多算 1 天）。 */
    window(now: number, windowDays: number, workspaceHash?: string): Map<string, UsageWindowRow>;
    /** 评估自动拉取候选（纯计算，不修改 profile；只统计该工作空间自身的调用）。 */
    evaluate(view: WorkspaceView, prof: WorkspaceProfile | null, pool: PoolSnapshot, cfg: Config, now: number): AutoPullOutcome;
    promotions7d(keyHash: string, now: number): number;
    /**
     * v1.9：计算应被闲置降级（idleDemoteDays）的自动晋升工具名。
     * 仅处理 `source==='auto'` 的常驻项（用户手动/采纳项永不自动移除）；晋升已满 idleDemoteDays 且在近 idleDemoteDays 个自然日内零调用。
     */
    idleAutoDemote(prof: WorkspaceProfile, cfg: Config, now: number): string[];
    /** 从 pinned 移除闲置自动常驻项（返回新 profile；不修改入参）。 */
    static withIdleDemoted(prof: WorkspaceProfile, tools: readonly string[], now: number): WorkspaceProfile;
    recordPromotion(prof: WorkspaceProfile, tool: string, now: number): void;
    /** 追加建议（上限 32，去重；返回新 profile 对象）。 */
    static withSuggestion(prof: WorkspaceProfile, tool: string, calls: number, sessions: number, now: number): WorkspaceProfile;
    /**
     * v1.10：一次性应用建议生命周期变化（新增 + 计数刷新 + 失效剔除），供 evaluateAutoPull 原子提交；
     * 不改变 profile.revision（建议为系统元数据，用户草稿 If-Match 不被后台评估打断）。
     */
    static withSuggestionChanges(prof: WorkspaceProfile, additions: readonly SuggestionUpdate[], refreshed: readonly SuggestionUpdate[], pruned: readonly string[], now: number): WorkspaceProfile;
    static withAcceptedSuggestion(prof: WorkspaceProfile, tool: string, now: number): WorkspaceProfile;
    static withDismissSuggestion(prof: WorkspaceProfile, tool: string, now: number, cooldownDays: number): WorkspaceProfile;
    /** best-effort 落盘（不影响策略返回）。retentionDays 默认窗口 14+2=16 天，最大 30 天。 */
    flush(now: number, retentionDays?: number): Promise<void>;
}
