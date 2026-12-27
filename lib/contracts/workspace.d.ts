export type WorkspaceMode = 'inherit' | 'custom';
export type WorkspaceToolState = 'pinned' | 'eligible' | 'denied';
export type AutoPullMode = 'off' | 'suggest' | 'auto';
export type WorkspaceSource = 'workingDirectory' | 'sessionHeader' | 'none';
export interface WorkspaceScope {
    restrict: boolean;
    allowPlugins: string[];
    allowTools: string[];
    allowTags: string[];
}
export interface WorkspaceProfile {
    schemaVersion: 1;
    key: string;
    roots: string[];
    displayName?: string;
    mode: WorkspaceMode;
    scope: WorkspaceScope;
    pinned: Array<{
        tool: string;
        source: 'manual' | 'adopted' | 'auto';
        since: number;
    }>;
    denied: Array<{
        tool: string;
        source: 'manual';
        since: number;
    }>;
    suppressed: Array<{
        tool: string;
        until: number;
        strikes: number;
    }>;
    suggestions: Array<{
        tool: string;
        calls: number;
        sessions: number;
        at: number;
    }>;
    autoPull: {
        mode: AutoPullMode;
    };
    revision: number;
    updatedAt: number;
}
export interface WorkspacePatch {
    displayName?: string;
    mode?: WorkspaceMode;
    scope?: WorkspaceScope;
    pinned?: string[];
    denied?: string[];
    autoPull?: {
        mode?: AutoPullMode;
    };
    clearSuppressed?: boolean;
}
export type WorkspaceConflictCode = 'WORKSPACE_PINNED_DENIED' | 'WORKSPACE_PINNED_OUT_OF_SCOPE' | 'WORKSPACE_PINNED_UNAVAILABLE' | 'WORKSPACE_PINNED_OVER_BUDGET' | 'TOOL_NOT_IN_POOL';
export interface WorkspaceConflict {
    tool: string;
    code: WorkspaceConflictCode;
}
export interface WorkspacePreview {
    pinnedCount: number;
    deniedCount: number;
    eligibleCount: number;
    /** v1.4：新会话 seed 工具数（pinned 生效集 ∪ base 可用集）。 */
    seedCount?: number;
    seedTokens: number;
    allTokens: number;
    savedRatio: number;
    conflicts: WorkspaceConflict[];
    /** v1.4：scope 中未匹配到池的插件 / 工具 / 标签（仅 restrict=true 时非空）。 */
    unmatched?: {
        plugins: string[];
        tools: string[];
        tags: string[];
    };
}
/** v1.38：宿主工作区会话成员投影（仅不透明 ref 与预设/创建时间，不含原始 sessionId/路径）。 */
export interface HostWorkspaceSessionMeta {
    ref: string;
    presetId?: string;
    createdAt?: string;
}
/** v1.17：DSH 宿主 workspaceRegistry 的只读投影（不修改宿主工作区记录）。 */
export interface HostWorkspaceMeta {
    id: string;
    title: string;
    sessionCount: number;
    createdAt?: string;
    updatedAt?: string;
    /** v1.38：宿主有序成员（有上限，完整数量见 sessionCount）。 */
    sessions?: HostWorkspaceSessionMeta[];
}
/** v1.17：宿主工作区同步能力与数量（/workspaces 与 /status 共用）。 */
export interface HostWorkspaceSyncInfo {
    supported: boolean;
    synced: number;
}
/** v1.17：GET /workspaces 的 data（保留 workspaces 字段，新增 hostSync）。 */
export interface WorkspaceListEnvelope {
    workspaces: WorkspaceSummary[];
    hostSync: HostWorkspaceSyncInfo;
}
export interface WorkspaceSummary {
    index: string;
    displayName: string;
    pathTail: string;
    hostId?: string;
    configured: boolean;
    mode: WorkspaceMode;
    revision: number;
    sessionCount: number;
    pinnedCount: number;
    deniedCount: number;
    pendingSuggestions: number;
    /** v1.17：匹配到的 DSH 宿主工作区元数据（含宿主会话计数）。 */
    hostWorkspace?: HostWorkspaceMeta;
}
export interface WorkspaceDetailTool {
    name: string;
    pluginId: string | null;
    managed: boolean;
    available: boolean;
    tokens: number | null;
    tags: string[];
    state: WorkspaceToolState;
    eligibleByScope: boolean;
    /** v1.4：是否为常驻候选（config.baseTools ∪ hints.baseCandidate），供面板同构预览。 */
    baseCandidate?: boolean;
    /** v1.11：解锁策略（auto=可自动解锁，manual=仅手动解锁），供面板预览精确过滤 hint 候选。 */
    unlockPolicy?: 'auto' | 'manual';
    /** v1.20：未纳管工具按动态推断元数据纳管（progressive 模式）。 */
    inferred?: boolean;
    callsInWindow: number;
    sessionsInWindow: number;
    suggestion?: {
        calls: number;
        sessions: number;
    };
}
export interface WorkspaceDetail extends WorkspaceSummary {
    tools: WorkspaceDetailTool[];
    /** v1.4：当前生效的 scope（inherit 时为默认 {restrict:false}），供面板回显与展示。 */
    scope?: WorkspaceScope;
    /**
     * v1.10：档案实际保存的配置（即使 mode=inherit 也返回保留的 scope/pinned/denied），
     * 供面板精确回显与无丢失保存；未配置档案时省略。
     */
    saved?: {
        scope: WorkspaceScope;
        pinned: string[];
        denied: string[];
    };
    autoPull: {
        mode: AutoPullMode;
        effective: {
            minCalls: number;
            minSessions: number;
            windowDays: number;
            cooldownDays: number;
            maxPerWeek: number;
            idleDemoteDays?: number;
        };
    };
    preview: WorkspacePreview;
}
export interface WorkspaceResult {
    ok: boolean;
    code?: string;
    detail?: WorkspaceDetail;
    /** v1.12：DELETE 成功后目标条目已从索引消失（无活跃会话）时返回已删除档案摘要，保证响应形状稳定。 */
    summary?: WorkspaceSummary;
    /** 冲突时的当前 revision（GW-E-609 时返回，供面板刷新）。 */
    currentRevision?: number;
}
export interface WorkspaceResolved {
    index: string;
    mode: WorkspaceMode;
    source: WorkspaceSource;
    hostId?: string;
}
export interface ManualResult {
    ok: boolean;
    code?: string;
    activeSetSize?: number;
}
