import type { ToolAvailability, ToolManifest } from './core.js';
import type { ManualResult, WorkspaceDetail, WorkspacePatch, WorkspacePreview, WorkspaceResolved, WorkspaceResult, WorkspaceSummary } from './workspace.js';
import type { GatewayStatus, ToolExplain } from './gateway.js';
import type { PoolEntry, PoolPluginsEnvelope } from './pool.js';
import type { AuditEvent, ConfigEnvelope, ConfigUpdateResult } from './audit-config.js';
/** C2：插件可见的网关服务（与 04 §3 一致）。 */
/** v1.27：错误聚合摘要（按 scope + code 聚合，summary 已脱敏，不含 agentId/路径）。 */
export interface DiagnosticsError {
    scope: string;
    code?: string;
    count: number;
    lastAt: number;
    summary: string;
}
/** v1.27：步骤摘要（GW-FR-011 / GW-T-301；不含消息原文与工具参数）。 */
export interface StepSummary {
    step: number;
    at: number;
    changed: boolean;
    visible: number;
    tokens: number;
    fingerprint: string;
    added: number;
    removed: number;
    blocked: number;
    candidates: number;
    workspace?: string;
}
/** v1.27：诊断快照（GET /api/tool-gateway/diagnostics 与 toolGateway.diagnostics() 返回）。 */
export interface DiagnosticsSnapshot {
    version: string;
    apiVersion: string;
    now: number;
    metrics: Record<string, number>;
    errors: DiagnosticsError[];
    steps: {
        stats: {
            recorded: number;
            changes: number;
            churnWarnings: number;
            buffered: number;
            max: number;
            threshold: number;
            windowChanges: number;
        };
        recent: StepSummary[];
    };
    logs: Array<{
        at: number;
        level: 'debug' | 'info' | 'warn' | 'error';
        event: string;
        fields?: Record<string, string | number | boolean>;
        suppressed?: number;
    }>;
    logStats: {
        emitted: number;
        suppressed: number;
        dropped: number;
        byLevel: Record<'debug' | 'info' | 'warn' | 'error', number>;
    };
    persistence?: {
        writes: number;
        writeFailures: number;
        coalesced: number;
        lastWriteMs: number;
        bytes: number;
    };
}
export interface ToolGatewayService {
    readonly apiVersion: string;
    /** v1.27：诊断快照（指标、错误摘要、步骤摘要、最近日志）；可选方法便于旧实现降级。 */
    diagnostics?(): DiagnosticsSnapshot;
    /** v1.27：登记一次运行时错误（指标 + 日志 + 最近错误摘要；可选方法）。 */
    recordError?(scope: string, err: unknown, code?: string): void;
    declare(manifest: ToolManifest): () => void;
    reportAvailability(report: ToolAvailability): () => void;
    reportAvailabilityBatch(reports: ToolAvailability[]): () => void;
    unlock(agentId: string | undefined, toolName: string): ManualResult;
    deny(agentId: string | undefined, toolName: string): ManualResult;
    undeny(agentId: string | undefined, toolName: string): ManualResult;
    status(agentId?: string): GatewayStatus;
    explain(agentId: string, toolName: string): ToolExplain | null;
    evaluate(agentId: string): ManualResult;
    /** v1.10：等待工作空间存储完成加载（冷启动面板/桥路由预热，幂等）。 */
    ready?(): Promise<void>;
    listWorkspaces(): WorkspaceSummary[];
    getWorkspace(index: string): WorkspaceDetail | null;
    putWorkspace(index: string, patch: WorkspacePatch, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    deleteWorkspace(index: string, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    resolveWorkspace(agentId: string): WorkspaceResolved | null;
    actWorkspaceSuggestion(index: string, toolName: string, action: 'accept' | 'dismiss', opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    /** 保存前预览（纯计算，不落盘；可选方法，缺失时 HTTP 桥返回 503 GW-E-604）。 */
    previewWorkspace?(index: string, patch: WorkspacePatch): {
        ok: boolean;
        message?: string;
        preview?: WorkspacePreview;
    };
    agentIdOfSessionIndex?(index: string): string | null;
    poolEntries?(agentId?: string): PoolEntry[];
    /** v1.19：工具池插件目录（宿主动态插件元数据 + 工具计数；缺失时 HTTP 桥返回 503）。 */
    poolPlugins?(agentId?: string): PoolPluginsEnvelope;
    auditEvents?(limit?: number, kind?: string): AuditEvent[];
    getConfig?(): ConfigEnvelope;
    updateConfig?(patch: unknown, opts: {
        ifMatch: number;
    }): ConfigUpdateResult;
}
export declare const API_VERSION = "1.33.0";
export declare const CONTRACTS_SCHEMA_VERSION: 1;
