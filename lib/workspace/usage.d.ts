import type { WorkspaceProfile } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
import type { WorkspaceView } from './types.js';
import type { UsageWindowRow } from './view.js';
import { type AutoPullOutcome, type SuggestionUpdate } from './usage-model.js';
export * from './usage-model.js';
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
