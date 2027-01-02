/** v1.38：会话身份、工作空间成员与会话级最小工具集契约（纯类型，无宿主/Node 依赖）。 */
import type { WorkspaceMode } from './workspace.js';
export type SessionRuntimeState = 'live' | 'restored' | 'snapshot' | 'unseen';
export type SessionToolsetMode = 'inherit' | 'custom';
export type SessionToolsetConflictCode = 'SESSION_ADD_NOT_IN_PRESET' | 'SESSION_ADD_WORKSPACE_DENIED' | 'SESSION_ADD_WORKSPACE_SCOPE' | 'SESSION_ADD_UNAVAILABLE' | 'SESSION_ADD_UNMANAGED' | 'SESSION_REMOVE_INTERNAL' | 'SESSION_REMOVE_NOT_DEFAULT' | 'SESSION_OVERRIDE_LIMIT' | 'SESSION_OVERRIDE_UNKNOWN_TOOL';
export interface SessionToolsetConflict {
    tool: string;
    code: SessionToolsetConflictCode;
}
export type SessionToolOrigin = 'internal' | 'preset' | 'base' | 'added' | 'removed' | 'workspace' | 'none';
export type SessionToolState = 'included' | 'excluded' | 'suspended' | 'blocked' | 'unavailable';
/** 工作空间详情会话列表中的单行摘要（不暴露原始 sessionId/cwd/标题）。 */
export interface WorkspaceSessionSummary {
    ref: string;
    presetId?: string;
    createdAt?: string;
    /** host=宿主工作区成员；observed=网关运行期观测到的会话。 */
    source: 'host' | 'observed';
    runtimeIndex?: string;
    runtimeState: SessionRuntimeState;
    ptcBypass?: true;
    /** 当前列出的网关工作空间索引。 */
    workspaceIndex: string;
    /** 运行时会话实际绑定的工作空间索引（可能因 cwd 与归属工作区不同而不同）。 */
    boundWorkspaceIndex?: string;
    toolset: {
        mode: SessionToolsetMode;
        revision: number;
        inheritedCount: number;
        effectiveCount: number;
        addedCount: number;
        removedCount: number;
        conflictCount: number;
    };
}
/** GET /workspaces/:idx/sessions 响应。 */
export interface WorkspaceSessionList {
    index: string;
    workspaceTitle: string;
    total: number;
    offset: number;
    limit: number;
    observedCount: number;
    hostWorkspace?: {
        id: string;
        sessionCount: number;
    };
    sessions: WorkspaceSessionSummary[];
}
/** 不启用会话覆盖时的继承默认最小工具集。 */
export interface SessionToolsetInherited {
    presetId: string | null;
    presetKnown: boolean;
    presetToolCount: number;
    /** 无会话覆盖时应进入基础集的可用工具（含内部入口）。 */
    baseTools: string[];
    /** 工作空间常驻快照（custom 工作空间策略生效时）。 */
    workspacePinned: string[];
    suspended: string[];
    baseActive: boolean;
    workspaceMode: WorkspaceMode;
}
export interface SessionToolsetOverrideView {
    mode: SessionToolsetMode;
    revision: number;
    added: string[];
    removed: string[];
    updatedAt?: number;
}
export interface SessionToolsetEffective {
    baseTools: string[];
    pinnedTools: string[];
    addedTools: string[];
    removedTools: string[];
    conflicts: SessionToolsetConflict[];
}
/** 单工具解释/编辑行（仅覆盖与该会话相关的工具，有上限）。 */
export interface SessionToolItem {
    name: string;
    pluginId: string | null;
    tokens: number | null;
    available: boolean;
    internal: boolean;
    inPreset: boolean;
    inInheritedBase: boolean;
    /** v1.41：工具位于会话可见域（预设可见域/宿主作用域）内，可在自定义最小工具集中添加。 */
    inSessionUniverse: boolean;
    included: boolean;
    origin: SessionToolOrigin;
    state: SessionToolState;
    reasonCode?: string;
}
export interface SessionRuntimeView {
    index: string;
    state: SessionRuntimeState;
    steps: number;
    baseCount?: number;
    activeCount?: number;
    visibleCount?: number;
    ptcBypass?: true;
}
/** GET /session/:ref 响应。revision 为会话覆盖版本（0 表示未自定义/继承）。 */
export interface SessionToolsetDetail {
    ref: string;
    workspaceIndex: string | null;
    workspaceTitle?: string;
    hostWorkspaceId?: string;
    source: 'host' | 'observed' | 'runtime';
    presetId?: string;
    presetKnown: boolean;
    runtime: SessionRuntimeView | null;
    inherited: SessionToolsetInherited;
    override: SessionToolsetOverrideView;
    effective: SessionToolsetEffective;
    tools: SessionToolItem[];
    revision: number;
}
/** PUT /session/:ref/toolset 请求体（自定义为相对继承默认的增量）。 */
export interface SessionToolsetPatch {
    mode: SessionToolsetMode;
    added?: string[];
    removed?: string[];
}
export interface SessionToolsetResult {
    ok: boolean;
    code?: string;
    detail?: SessionToolsetDetail;
    currentRevision?: number;
}
