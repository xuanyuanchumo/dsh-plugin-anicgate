/**
 * v1.33：HTTP 桥路由公共契约域（从 bridge/route-table.ts 拆分）。
 * 承载路径常量、HTTP 方法、持久化适配接口、BridgeError 与路由上下文/响应/端点描述类型；
 * 不依赖任何路由实现或网络句柄。
 */
import type { IncomingMessage } from 'node:http';
import type { GatewayServiceFace } from './service.js';
import type { BridgeConfig } from './config.js';
export declare const API_BASE = "/api/tool-gateway";
export declare const WORKSPACES_BASE = "/api/tool-gateway/workspaces";
/** v1.38：会话级只读/配置前缀（避免与 exact /sessions 冲突）。 */
export declare const SESSION_BASE = "/api/tool-gateway/session";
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
