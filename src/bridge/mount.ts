/**
 * 单包宿主侧的面板桥挂载助手（纯装配，不导出为包入口）：
 * - 仅在宿主提供 webServer 且 bridge.enabled=true 时注册 14 条 HTTP 路由（13 exact + 1 prefix）；
 * - 通过 getService/getConfig 访问同包 GatewayCore，避免跨插件服务查找；
 * - 返回统一 disposer，由根入口的唯一 ctx.effect 负责 HMR/卸载清理。
 */
import type { BridgeConfig } from './config.js'
import {
  createBridge,
  registerBridge,
  type BridgeDeps,
  type BridgePersistence,
  type WebServerFace,
} from './routes.js'
import type { GatewayServiceFace } from './service.js'

export interface BridgeHostFace {
  get?: (name: string, strict?: boolean) => unknown
  webServer?: unknown
  [key: string]: unknown
}

export function webServerOf(host: BridgeHostFace): WebServerFace | undefined {
  try {
    const viaGet = host.get?.('webServer', false)
    if (viaGet && typeof viaGet === 'object') return viaGet as WebServerFace
  } catch {
    // 宿主 get 可能对未注入服务抛错：按缺失处理
  }
  const direct = host.webServer
  return direct && typeof direct === 'object' ? (direct as WebServerFace) : undefined
}

export interface MountBridgeOptions {
  /** 启动时归一化后的桥配置（决定是否挂载）。 */
  config: BridgeConfig
  /** 动态配置源（面板 PUT /config 后同步超时/限流）。 */
  getConfig?: () => BridgeConfig
  /** v1.16：可选配置持久化适配器（宿主 configEditor 可选能力）。 */
  persistence?: BridgePersistence
  getService: () => GatewayServiceFace | null | undefined
  /** v1.27：桥错误响应回调（指标/日志接线）。 */
  onHttpError?: BridgeDeps['onHttpError']
  /** v1.27：路由注册失败回调（观测接线）。 */
  onRouteError?: (err: unknown, path: string) => void
}

/** 挂载面板桥；无 webServer 或 bridge.enabled=false 时返回 null。 */
export function mountBridge(host: BridgeHostFace, opts: MountBridgeOptions): (() => void) | null {
  if (!opts.config.enabled) return null
  const webServer = webServerOf(host)
  if (!webServer) return null
  const bridge = createBridge({
    getService: opts.getService,
    config: opts.config,
    ...(opts.getConfig ? { getConfig: opts.getConfig } : {}),
    ...(opts.persistence ? { persistence: opts.persistence } : {}),
    ...(opts.onHttpError ? { onHttpError: opts.onHttpError } : {}),
  })
  return registerBridge(webServer, bridge, opts.onRouteError)
}
