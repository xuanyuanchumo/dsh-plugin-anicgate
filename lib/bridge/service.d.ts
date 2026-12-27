/**
 * 面板桥对 `toolGateway` 服务的结构化视图（C2 契约的消费子集）。
 * 只做类型声明、不产生运行时依赖：host 插件缺失或版本不同都按可选方法逐项探测（缺失 → 503 GW-E-604）。
 * 字段语义与 `docs/网关端规范/04-契约与接口设计.md` §3/§6 及 `src/contracts.ts` 保持同步。
 */
import type { AuditExportResult, AuditQuery, AuditQueryResult, DiagnosticsSnapshot, HostWorkspaceMeta, HostWorkspaceSyncInfo, PoolPluginsEnvelope, SessionToolsetDetail, SessionToolsetResult, WorkspaceSessionList } from '../contracts.js';
export type WorkspaceMode = 'inherit' | 'custom';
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
    /** v1.17：宿主工作区同步元数据。 */
    hostWorkspace?: HostWorkspaceMeta;
}
export interface WorkspaceDetail extends WorkspaceSummary {
    tools: unknown[];
    scope?: unknown;
    autoPull: unknown;
    preview: unknown;
}
export interface WorkspacePatch {
    displayName?: string;
    mode?: WorkspaceMode;
    scope?: unknown;
    pinned?: string[];
    denied?: string[];
    autoPull?: unknown;
    clearSuppressed?: boolean;
}
export interface WorkspaceResult {
    ok: boolean;
    code?: string;
    detail?: WorkspaceDetail;
    /** v1.12：DELETE 后条目已不在索引（无活跃会话）时的已删除档案摘要。 */
    summary?: WorkspaceSummary;
    currentRevision?: number;
}
export interface ConfigEnvelope {
    revision: number;
    config: Record<string, unknown>;
}
export interface ConfigUpdateResult {
    ok: boolean;
    code?: string;
    errors?: string[];
    revision?: number;
    config?: Record<string, unknown>;
    warnings?: string[];
    /** v1.16：持久化结果由 HTTP 桥按宿主 configEditor 能力附加。 */
    persistence?: {
        supported?: boolean;
        persisted?: boolean;
        reason?: string;
    };
}
export interface ManualResultLike {
    ok: boolean;
    code?: string;
    activeSetSize?: number;
}
export interface PoolEntryLike {
    name: string;
    managed: boolean;
    available: boolean;
    reasonCode?: string;
    tokens: number | null;
    tags: string[];
    baseCandidate: boolean;
    state: 'active' | 'suspended' | 'denied' | 'absent' | 'manual';
    pluginId: string | null;
    /** v1.20：progressive 动态托管标记。 */
    inferred?: boolean;
}
/** 桥读取的最小子集（其余字段透传给浏览器面板，不在此重复声明）。 */
export interface GatewayStatusLike {
    sessions: unknown[];
    [key: string]: unknown;
}
/** 桥实际调用的最小服务面（全部方法按鸭子类型探测）。 */
export interface GatewayServiceFace {
    readonly apiVersion?: string;
    /** v1.27：诊断快照（指标/错误/步骤/日志）；缺失时 GET /diagnostics 返回 503 GW-E-604。 */
    diagnostics?(): DiagnosticsSnapshot;
    /** v1.27：桥未知异常统一登记（指标 + 日志 + 最近错误摘要）。 */
    recordError?(scope: string, err: unknown, code?: string): void;
    /** v1.10：桥在分发前等待存储/工作空间初始化完成（缺失时按已就绪处理）。 */
    ready?(): Promise<void>;
    status(agentId?: string): GatewayStatusLike;
    explain(agentId: string, toolName: string): unknown;
    unlock?(agentId: string | undefined, toolName: string): ManualResultLike;
    deny?(agentId: string | undefined, toolName: string): ManualResultLike;
    undeny?(agentId: string | undefined, toolName: string): ManualResultLike;
    listWorkspaces?(): WorkspaceSummary[];
    getWorkspace?(index: string): WorkspaceDetail | null;
    putWorkspace?(index: string, patch: WorkspacePatch, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    deleteWorkspace?(index: string, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    actWorkspaceSuggestion?(index: string, toolName: string, action: 'accept' | 'dismiss', opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    /** v1.8：保存前预览（纯计算不落盘；缺失时 POST /workspaces/:idx/preview 返回 503 GW-E-604）。 */
    previewWorkspace?(index: string, patch: WorkspacePatch): {
        ok: boolean;
        message?: string;
        preview?: unknown;
    };
    /** v1.38：宿主工作空间会话成员分页投影（缺失时 GET /workspaces/:idx/sessions 返回 503）。 */
    listWorkspaceSessions?(index: string, opts?: {
        offset?: number;
        limit?: number;
    }): WorkspaceSessionList | null;
    /** v1.38：会话最小工具集只读详情（缺失时 GET /session/:ref 返回 503）。 */
    getSessionToolset?(ref: string): SessionToolsetDetail | null;
    /** v1.39：写入会话级最小工具集 delta（缺失时 PUT /session/:ref/toolset 返回 503）。 */
    putSessionToolset?(ref: string, patch: {
        mode: 'inherit' | 'custom';
        added?: readonly string[];
        removed?: readonly string[];
    }, opts: {
        ifMatch: number;
    }): Promise<SessionToolsetResult> | SessionToolsetResult;
    agentIdOfSessionIndex?(index: string): string | null;
    poolEntries?(agentId?: string): PoolEntryLike[];
    /** v1.19：工具池动态插件目录（缺失时 GET /pool/plugins 返回 503 GW-E-604）。 */
    poolPlugins?(agentId?: string): PoolPluginsEnvelope;
    auditEvents?(limit?: number, kind?: string): unknown[];
    /** v1.17：审计服务端过滤/分页/统计/分面（缺失时桥降级到 auditEvents）。 */
    auditQuery?(filter?: AuditQuery): AuditQueryResult;
    /** v1.17：审计导出（CSV/JSON）。 */
    auditExport?(format: 'csv' | 'json', filter?: AuditQuery): AuditExportResult;
    /** v1.17：宿主工作区同步能力与数量。 */
    hostWorkspaceStatus?(): HostWorkspaceSyncInfo;
    getConfig?(): ConfigEnvelope;
    updateConfig?(patch: unknown, opts: {
        ifMatch: number;
    }): ConfigUpdateResult | Promise<ConfigUpdateResult>;
}
