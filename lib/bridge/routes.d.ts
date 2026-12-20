/**
 * 面板 HTTP 桥：15 条逻辑路由（9 条 exact + 1 条 workspaces 前缀分发 5 条子路由 + config 的 GET/PUT 共用 exact）。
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
export interface BridgeDeps {
    getService: () => GatewayServiceFace | null | undefined;
    config: BridgeConfig;
    /** 可选动态配置源：面板 PUT /config 后在不重挂路由的前提下同步超时/限流阈值。 */
    getConfig?: () => BridgeConfig;
    now?: () => number;
}
/** 全部对外路由注册清单：9 条 exact + 1 条 workspaces 前缀（覆盖 5 条子路由与列表）。 */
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
