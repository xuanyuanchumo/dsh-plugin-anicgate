/**
 * 面板 HTTP 桥：18 条逻辑路由（11 条 exact + 1 条 workspaces 前缀分发 6 条子路由 + config 的 GET/PUT 共用 exact）。
 * 路由注册强制单对象签名 `webServer.register({ kind, path, handler })`；仅当宿主提供 webServer 时注册。
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { GatewayServiceFace } from './service.js';
import { type BridgeConfig } from './config.js';
import { DESKTOP_MARKER, TokenBucket } from './http.js';
export declare const API_BASE = "/api/tool-gateway";
export declare const WORKSPACES_BASE = "/api/tool-gateway/workspaces";
export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
export { DEFAULT_BRIDGE_CONFIG, normalizeBridgeConfig, type BridgeConfig } from './config.js';
/** 宿主 webServer 路由对象（DSH WebRoute 的兼容子集）。 */
export interface WebRoute {
    kind: 'exact' | 'prefix';
    path: string;
    auth: 'anonymous';
    handler: (req: IncomingMessage, res: ServerResponse) => Promise<void> | void;
}
export interface WebServerFace {
    register?: (route: WebRoute) => () => void;
}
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
export interface BridgeDeps {
    getService: () => GatewayServiceFace | null | undefined;
    config: BridgeConfig;
    /** 可选动态配置源：面板 PUT /config 后在不重挂路由的前提下同步超时/限流阈值。 */
    getConfig?: () => BridgeConfig;
    /** 可选官方配置持久化能力；缺失时 PUT /config 仅运行时生效并明确回报。 */
    persistence?: BridgePersistence;
    now?: () => number;
}
/** v1.17：全部对外路由注册清单：11 条 exact + 1 条 workspaces 前缀（覆盖 7 条子路由与列表，共 18 条逻辑路由）。 */
export declare function bridgeRoutes(handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>): WebRoute[];
export interface Bridge {
    config: BridgeConfig;
    limiter: TokenBucket;
    readLimiter: TokenBucket;
    handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
    routes: WebRoute[];
}
/** 创建 HTTP 桥（纯函数式装配，不依赖 Cordis，便于单测）。 */
export declare function createBridge(deps: BridgeDeps): Bridge;
/** 把路由挂到宿主 webServer：单对象签名；单条失败不影响其余；返回统一 disposer。 */
export declare function registerBridge(webServer: WebServerFace, bridge: Bridge): () => void;
export { DESKTOP_MARKER };
