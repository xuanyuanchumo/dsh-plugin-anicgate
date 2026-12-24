/**
 * v1.32：HTTP 桥路由表与参数解析纯域（从 bridge/routes.ts 拆分）。
 * 承载路径常量、方法/上下文/响应类型、请求参数解析（limit/审计过滤/会话解析）、workspaces 前缀分发、
 * 20 条逻辑路由的 exact 组构建与查找表；不参与桥实例生命周期与网络监听。
 */
import type { IncomingMessage } from 'node:http';
import type { GatewayServiceFace } from './service.js';
import type { BridgeConfig } from './config.js';
export declare const API_BASE = "/api/tool-gateway";
export declare const WORKSPACES_BASE = "/api/tool-gateway/workspaces";
export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
export interface BridgePersistenceInfo {
    supported: boolean;
}
export interface BridgePersistenceResult {
    persisted: boolean;
    reason?: 'unavailable' | 'failed';
}
/** v1.16：可选配置持久化适配器（index.ts 按宿主 configEditor 能力注入）。 */
export interface BridgePersistence {
    info(): BridgePersistenceInfo;
    persist(nextConfig: Record<string, unknown>): Promise<BridgePersistenceResult>;
}
export declare class BridgeError extends Error {
    readonly code: string;
    readonly status?: number | undefined;
    readonly headers?: Record<string, string> | undefined;
    /** v1.8：GW-E-601 配置校验错误路径等结构化细节（仅字段路径，不含用户输入值）。 */
    readonly errors?: string[] | undefined;
    constructor(code: string, status?: number | undefined, headers?: Record<string, string> | undefined, 
    /** v1.8：GW-E-601 配置校验错误路径等结构化细节（仅字段路径，不含用户输入值）。 */
    errors?: string[] | undefined);
}
export interface RouteContext {
    req: IncomingMessage;
    url: URL;
    service: GatewayServiceFace;
    cfg: BridgeConfig;
    body: unknown;
    mode: Method;
    persistence?: BridgePersistence;
}
export interface Reply {
    data: unknown;
    /** 显式 ETag；'' 表示不发送 ETag；undefined 表示按 data 自动计算（仅 GET）。 */
    etag?: string;
}
export interface EndpointDef {
    write: boolean;
    handle: (ctx: RouteContext) => Promise<Reply> | Reply;
}
export interface ExactGroup {
    path: string;
    methods: Partial<Record<Method, EndpointDef>>;
}
export interface WorkspaceClass {
    kind: 'list' | 'detail' | 'suggestion' | 'preview';
    idx?: string;
    allowed: Method[];
    write: boolean;
}
export declare function classifyWorkspaces(pathname: string): WorkspaceClass | null;
export declare function allowHeader(allowed: Method[]): Record<string, string>;
export declare function handleWorkspaces(ws: WorkspaceClass, ctx: RouteContext): Promise<Reply>;
export declare function buildExactGroups(): ExactGroup[];
export declare const EXACT_GROUPS: readonly ExactGroup[];
export declare const EXACT_BY_PATH: Map<string, ExactGroup>;
