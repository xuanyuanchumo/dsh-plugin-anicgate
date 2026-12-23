/**
 * 单包宿主侧的面板桥挂载助手（纯装配，不导出为包入口）：
 * - 仅在宿主提供 webServer 且 bridge.enabled=true 时注册 14 条 HTTP 路由（13 exact + 1 prefix）；
 * - 通过 getService/getConfig 访问同包 GatewayCore，避免跨插件服务查找；
 * - 返回统一 disposer，由根入口的唯一 ctx.effect 负责 HMR/卸载清理。
 */
import type { BridgeConfig } from './config.js';
import { type BridgeDeps, type BridgePersistence, type WebServerFace } from './routes.js';
import type { GatewayServiceFace } from './service.js';
export interface BridgeHostFace {
    get?: (name: string, strict?: boolean) => unknown;
    webServer?: unknown;
    [key: string]: unknown;
}
export declare function webServerOf(host: BridgeHostFace): WebServerFace | undefined;
export interface MountBridgeOptions {
    /** 启动时归一化后的桥配置（决定是否挂载）。 */
    config: BridgeConfig;
    /** 动态配置源（面板 PUT /config 后同步超时/限流）。 */
    getConfig?: () => BridgeConfig;
    /** v1.16：可选配置持久化适配器（宿主 configEditor 可选能力）。 */
    persistence?: BridgePersistence;
    getService: () => GatewayServiceFace | null | undefined;
    /** v1.27：桥错误响应回调（指标/日志接线）。 */
    onHttpError?: BridgeDeps['onHttpError'];
    /** v1.27：路由注册失败回调（观测接线）。 */
    onRouteError?: (err: unknown, path: string) => void;
}
/** 挂载面板桥；无 webServer 或 bridge.enabled=false 时返回 null。 */
export declare function mountBridge(host: BridgeHostFace, opts: MountBridgeOptions): (() => void) | null;
