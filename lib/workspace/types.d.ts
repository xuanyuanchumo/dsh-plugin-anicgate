export type { AutoPullMode, HostWorkspaceMeta, HostWorkspaceSessionMeta, HostWorkspaceSyncInfo, WorkspaceConflict, WorkspaceConflictCode, WorkspaceDetail, WorkspaceDetailTool, WorkspaceListEnvelope, WorkspaceMode, WorkspacePatch, WorkspacePreview, WorkspaceProfile, WorkspaceResult, WorkspaceScope, WorkspaceSource, WorkspaceSummary, WorkspaceToolState, WorkspaceResolved, } from '../contracts.js';
import type { AutoPullMode, HostWorkspaceMeta, WorkspaceConflict, WorkspaceMode, WorkspaceProfile, WorkspaceScope } from '../contracts.js';
export interface WorkspaceKey {
    readonly kind: 'local' | 'host';
    readonly hostId?: string;
    readonly canonical: string;
    readonly pathTail: string;
    /** `L:<canonical>` 或 `H:<hostId>:<canonical>`（仅内部/持久化）。 */
    readonly key: string;
}
export interface WorkspaceView {
    readonly index: string | null;
    readonly key: string | null;
    readonly mode: WorkspaceMode;
    readonly revision: number;
    /** 生效的常驻：mode='custom' 且未被 denied/范围外/不可用剔除（保存序）。 */
    readonly pinnedEff: string[];
    readonly denied: ReadonlySet<string>;
    readonly allowed: ReadonlySet<string>;
    readonly seed: string[];
    readonly seedTokens: number;
    readonly allTokens: number;
    readonly savedRatio: number;
    readonly overBudget: boolean;
    readonly conflicts: WorkspaceConflict[];
    readonly unmatched: {
        plugins: string[];
        tools: string[];
        tags: string[];
    };
    readonly baseExcluded: string[];
}
/** 运行时索引条目（不持久化）。 */
export interface WorkspaceIndexEntry {
    readonly index: string;
    readonly key: string;
    readonly pathTail: string;
    readonly displayName: string;
    readonly hostId?: string;
    readonly roots: readonly string[];
    readonly canonical: string;
    readonly kind: 'local' | 'host';
    readonly configured: boolean;
    /** v1.17：匹配到的 DSH 宿主工作区（只读元数据；不持久化）。 */
    readonly hostWorkspace?: HostWorkspaceMeta;
}
export interface WorkspaceStoreFile {
    schemaVersion: 1;
    updatedAt: number;
    profiles: WorkspaceProfile[];
    checksum: string;
}
export interface WorkspaceUsageFile {
    schemaVersion: 1;
    days: Record<string, Record<string, {
        calls: number;
        sessions: string[];
    }>>;
    promotions: Array<{
        day: string;
        tool: string;
        workspaceKeyHash: string;
    }>;
}
export interface WorkspaceStoreState {
    revision: number;
    profiles: readonly WorkspaceProfile[];
    index: ReadonlyMap<string, WorkspaceIndexEntry>;
    degraded: 'none' | 'backup' | 'reset';
}
export declare const INHERIT_SCOPE: WorkspaceScope;
export type _KeepAutoPull = AutoPullMode;
/** v1.38：工作空间会话成员投影（由宿主成员 + 网关观测合并去重后的有序列表）。 */
export interface WorkspaceSessionMember {
    ref: string;
    source: 'host' | 'observed';
    presetId?: string;
    createdAt?: string;
}
export interface WorkspaceSessionsSnapshot {
    index: string;
    workspaceTitle: string;
    hostWorkspace?: HostWorkspaceMeta;
    members: WorkspaceSessionMember[];
    /** 仅网关观测到的会话数量（用于摘要显示与测试）。 */
    observedCount: number;
}
/** v1.38：跨工作空间按 sessionRef 定位会话归属。 */
export interface SessionMemberLocation {
    ref: string;
    index: string | null;
    workspaceTitle?: string;
    hostWorkspaceId?: string;
    source: 'host' | 'observed';
    presetId?: string;
    createdAt?: string;
}
