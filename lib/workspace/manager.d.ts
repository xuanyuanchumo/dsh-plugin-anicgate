/** v1.36：工作空间管理器策略收口（从 workspace/manager.ts 拆分）：自动拉取建议/评估与模式判定。 */
import type { AutoPullMode, WorkspaceProfile, WorkspaceResult } from '../contracts.js';
import type { Config } from '../config.js';
import { cmpStr } from '../util/text.js';
import { WorkspaceManagerView } from './manager-view.js';
export { type WorkspaceManagerOptions, type ResolvedWorkspace, type ResolveOptions, } from './manager-base.js';
export declare class WorkspaceManager extends WorkspaceManagerView {
    actWorkspaceSuggestion(index: string, toolName: string, action: 'accept' | 'dismiss', opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    /**
     * 会话结束后的自动拉取评估（A15）：v1.9 先执行闲置自动常驻降级（idleDemoteDays，仅 source='auto'），
     * 再按模式写入 suggestions 或 auto 提升一个（受 maxPerWeek 与 maxPinnedTools 限制）。
     */
    evaluateAutoPull(keyString: string, _sessionId?: string): Promise<{
        suggestions: number;
        promoted: string | null;
        demoted: string[];
        refreshed?: number;
        pruned?: number;
    }>;
    /** 当前状态下某工具的自动拉取资格（面板/explain 用）。 */
    autoPullModeOf(prof: WorkspaceProfile | null, cfg: Config): AutoPullMode;
}
export { cmpStr };
