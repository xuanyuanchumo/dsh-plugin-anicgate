import type { UnmanagedPolicy } from './core.js';
export interface AuditEvent {
    ts: number;
    kind: string;
    actor: 'policy' | 'user' | 'guard' | 'system';
    tool?: string;
    reasonCode?: string;
    workspace?: string;
    detail?: Record<string, string | number | boolean>;
}
/** v1.20：gateway_tools 发现/激活入口的检索条目（描述截断、无参数 schema 泄漏）。 */
export interface GatewayToolSearchItem {
    name: string;
    pluginId: string | null;
    description: string;
    tags: string[];
    active: boolean;
    available: boolean;
    manual: boolean;
}
export interface GatewayToolActivationItem {
    name: string;
    ok: boolean;
    code: 'ACTIVATED' | 'ALREADY_ACTIVE'
    /** v1.24：显式释放成功 / 工具原本未激活。 */
     | 'DEACTIVATED' | 'ALREADY_INACTIVE'
    /** v1.24：内部入口工具（gateway_tools/gateway_status）不可释放。 */
     | 'INTERNAL_PROTECTED' | 'NOT_REGISTERED' | 'UNAVAILABLE' | 'USER_DENIED' | 'WORKSPACE_DENIED' | 'WORKSPACE_SCOPE_BLOCKED' | 'MANUAL_ONLY' | 'SUSPENDED' | 'UNMANAGED' | 'BLOCKED_BY_MAX_ACTIVE' | 'BLOCKED_BY_TOKEN_BUDGET'
    /** v1.22：工具不在当前会话 Preset 的真实可见作用域内（激活无意义）。 */
     | 'PRESET_SCOPE_BLOCKED';
    queued?: boolean;
}
export interface GatewayToolsResult {
    ok: boolean;
    action: string;
    error?: {
        code: string;
        message: string;
    };
    policy?: UnmanagedPolicy;
    items?: GatewayToolSearchItem[];
    total?: number;
    activeCount?: number;
    visibleCount?: number;
    modelVisibleCount?: number;
    hostExemptVisibleCount?: number;
    /** v1.24：total 表示命中/可发现总数；超过 limit 时 truncated=true。 */
    truncated?: boolean;
    results?: GatewayToolActivationItem[];
    note?: string;
}
/** v1.17：审计查询过滤（全部可选；服务端做长度/范围收敛）。 */
export interface AuditQuery {
    kind?: string;
    tool?: string;
    actor?: AuditEvent['actor'];
    workspace?: string;
    reasonCode?: string;
    /** 跨 kind/tool/actor/workspace/reasonCode/detail 的大小写不敏感子串搜索。 */
    q?: string;
    /** 起始时间戳（ms，含）；非法值被忽略。 */
    since?: number;
    /** 截止时间戳（ms，含）；非法值被忽略。 */
    until?: number;
    offset?: number;
    limit?: number;
    /** 默认 desc（最新在前）；asc 供导出/排障使用。 */
    order?: 'asc' | 'desc';
}
/** v1.17：审计查询统计与分面（facets 基于当前全部留存事件，便于构建稳定筛选项）。 */
export interface AuditQueryStats {
    stored: number;
    matched: number;
    dropped: number;
    retentionDays: number;
    maxEntries: number;
}
export interface AuditQueryFacets {
    kinds: Array<{
        value: string;
        count: number;
    }>;
    actors: Array<{
        value: string;
        count: number;
    }>;
    workspaces: Array<{
        value: string;
        count: number;
    }>;
    tools: Array<{
        value: string;
        count: number;
    }>;
    /** v1.17：原因码分面（GW-E-* 等）。 */
    reasonCodes: Array<{
        value: string;
        count: number;
    }>;
}
export interface AuditQueryResult {
    items: AuditEvent[];
    total: number;
    offset: number;
    limit: number;
    stats: AuditQueryStats;
    facets: AuditQueryFacets;
}
/** v1.17：GET /audit/export 结果（内容已在服务端做公式注入防护与脱敏）。 */
export interface AuditExportResult {
    format: 'csv' | 'json';
    filename: string;
    mime: string;
    content: string;
    total: number;
    exported: number;
    truncated: boolean;
}
/** 配置持久化能力/结果（v1.16：可选宿主 configEditor，缺失时仅运行时生效）。 */
export interface ConfigPersistenceInfo {
    supported: boolean;
}
export interface ConfigPersistenceResult {
    supported?: boolean;
    persisted: boolean;
    reason?: 'unavailable' | 'failed';
}
/** 配置信封（GET /config 的 data）。 */
export interface ConfigEnvelope {
    revision: number;
    config: Record<string, unknown>;
    /** v1.16：宿主官方配置持久化能力探测。 */
    persistence?: ConfigPersistenceInfo;
}
/** PUT /config 结果：失败携带错误码（GW-E-601 / GW-E-605）与可读错误路径。 */
export interface ConfigUpdateResult {
    ok: boolean;
    code?: string;
    errors?: string[];
    revision?: number;
    config?: Record<string, unknown>;
    /** v1.9：需重启才能完全生效的变更提示（如 WORKSPACE_STORE_DIR_RESTART_REQUIRED）。 */
    warnings?: string[];
    /** v1.16：面板保存是否经官方配置编辑器持久化到宿主 profile。 */
    persistence?: ConfigPersistenceResult;
}
