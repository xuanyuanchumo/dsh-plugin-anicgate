/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：可见性应用、工作区事实同步与手动/工作区动作。 */
import type { GatewayToolSearchItem, HostWorkspaceSyncInfo, ManualResult, ToolExplain, WorkspaceDetail, WorkspacePatch, WorkspaceResolved, WorkspaceResult, WorkspaceSummary } from '../contracts.js';
import type { ToolRecord } from '../model/types.js';
import { type WorkspaceFactRead } from './workspace-fact.js';
import { type SessionEntry } from '../session/session.js';
import type { WorkspaceView } from '../workspace/types.js';
import { type AgentLike } from './core-helpers.js';
import { GatewayCoreVisible } from './core-visible.js';
export declare abstract class GatewayCorePolicy extends GatewayCoreVisible {
    protected applyVisibility(entry: SessionEntry, agent: AgentLike, view: WorkspaceView | null): boolean;
    protected readWorkspaceFact(agent: AgentLike): WorkspaceFactRead;
    protected onWorkspaceCommitted(evt: {
        key: string;
        index: string | null;
        profile: unknown;
        tighten: boolean;
    }): void;
    protected entryOrError(agentId: string | undefined): {
        entry?: SessionEntry;
        error?: ManualResult;
    };
    unlock(agentId: string | undefined, toolName: string): ManualResult;
    deny(agentId: string | undefined, toolName: string): ManualResult;
    undeny(agentId: string | undefined, toolName: string): ManualResult;
    /**
     * v1.41：首次隐藏调用反馈后立即放行该工具。
     * 首调仍由 guard 返回 NOT_ACTIVE；满足自动解锁条件的工具在此立即写入 activeSet/feedbackActivated
     * 并通过 v1.42 微任务合并刷新 restrict 与持久化，使同一步并行调用及后续步骤直接放行，不再依赖下一次 pre-step 才释放。
     */
    protected promoteFeedbackToolNow(entry: SessionEntry, toolName: string): boolean;
    /** v1.42：guard/pre-execute 唤醒栈内不同步改宿主 restrict，微任务合并刷新当前激活集。 */
    protected scheduleFeedbackVisibility(entry: SessionEntry): void;
    protected reapplyAfterManual(entry: SessionEntry): void;
    evaluate(agentId: string): ManualResult;
    explain(agentId: string, toolName: string): ToolExplain | null;
    resolveWorkspace(agentId: string): WorkspaceResolved | null;
    listWorkspaces(): WorkspaceSummary[];
    /** v1.17：宿主工作区同步能力与数量。 */
    hostWorkspaceStatus(): HostWorkspaceSyncInfo;
    getWorkspace(index: string): WorkspaceDetail | null;
    putWorkspace(index: string, patch: WorkspacePatch, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    deleteWorkspace(index: string, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    actWorkspaceSuggestion(index: string, toolName: string, action: 'accept' | 'dismiss', opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    /** 保存前预览（纯计算，不落盘）。 */
    previewWorkspace(index: string, patch: unknown): {
        ok: boolean;
        message?: string;
        preview?: import('../contracts.js').WorkspacePreview;
    };
    /** v1.20：会话级可发现性过滤——已用户/工作空间禁止或范围外的工具不出现在发现结果中，避免诱导无效激活。 */
    protected isDiscoverableInSession(rec: ToolRecord, entry: SessionEntry | undefined, view: WorkspaceView | null): boolean;
    /** v1.30：工具搜索（打分排序委托 discover 纯函数域；核心提供会话可见集与可发现性过滤）。 */
    protected searchGatewayTools(entry: SessionEntry | undefined, query: string, limit: number): {
        items: GatewayToolSearchItem[];
        matched: number;
    };
    /** v1.30：工具列表（无关键词；按插件/名称稳定排序，委托 discover 纯函数域）。 */
    protected listGatewayTools(entry: SessionEntry | undefined, limit: number): {
        items: GatewayToolSearchItem[];
        total: number;
    };
}
