/**
 * v1.38：会话身份与最小工具集投影域（从 core-service 按领域拆分）。
 * 负责把宿主工作空间成员、网关运行时会话与工作空间策略合成为会话级摘要/详情；
 * 只读投影，不修改宿主工作空间或会话内容，不暴露原始 sessionId/路径/标题。
 */
import type { SessionRuntimeState, SessionToolsetDetail, SessionToolsetResult, WorkspaceSessionList, WorkspaceSessionSummary } from '../contracts.js';
import type { SessionEntry } from '../session/session.js';
import type { SessionMemberLocation, WorkspaceSessionMember } from '../workspace/types.js';
import { GatewayCoreService } from './core-service.js';
interface SessionContext {
    ref: string;
    member: WorkspaceSessionMember | null;
    location: SessionMemberLocation | null;
    entry: SessionEntry | null;
    workspaceIndex: string | null;
    workspaceTitle?: string;
    hostWorkspaceId?: string;
    source: 'host' | 'observed' | 'runtime';
    presetId: string | null;
    presetKnown: boolean;
    presetTools: string[];
}
export declare abstract class GatewayCoreSession extends GatewayCoreService {
    protected runtimeStateOf(entry: SessionEntry): SessionRuntimeState;
    protected runtimeEntriesByRef(): Map<string, SessionEntry>;
    /** 解析某 sessionRef 的上下文：宿主成员/观测归属 + 运行时会话 + 预设默认工具集。 */
    protected resolveSessionContext(ref: string, runtimeMap?: Map<string, SessionEntry>): SessionContext | null;
    /**
     * 获取某会话的当前有效工作空间视图。
     * v1.38：以当前已提交的工作空间档案实时合成（denied/scope/pinned 始终是硬上界，
     * 不被运行期旧冻结视图滞后遮蔽；运行期实际应用仍由 pre-step 的收紧/对账流程完成）。
     */
    protected sessionViewFor(ctx: SessionContext): import("../workspace/types.js").WorkspaceView | null;
    protected solveForContext(ctx: SessionContext): {
        solution: import("../session/toolset-solver.js").SessionToolsetSolution;
        override: import("../contracts.js").SessionToolsetOverrideView;
        view: import("../workspace/types.js").WorkspaceView | null;
    };
    protected summaryOfContext(ctx: SessionContext, listedIndex: string): WorkspaceSessionSummary;
    /** v1.38：GET /workspaces/:idx/sessions（分页成员摘要，不暴露原始会话标识）。 */
    listWorkspaceSessions(index: string, opts?: {
        offset?: number;
        limit?: number;
    }): WorkspaceSessionList | null;
    /** v1.38：GET /session/:ref（当前会话继承默认最小工具集与运行态只读投影）。 */
    getSessionToolset(ref: string): SessionToolsetDetail | null;
    /** v1.39：PUT /session/:ref/toolset —— 校验 If-Match、持久化 delta、审计并触发在途会话下一步重算。 */
    putSessionToolset(ref: string, patch: {
        mode: 'inherit' | 'custom';
        added?: readonly string[];
        removed?: readonly string[];
    }, opts: {
        ifMatch: number;
    }): Promise<SessionToolsetResult>;
}
export {};
