/**
 * `dsh-tool-gateway-client` 宿主侧入口（Cordis 插件）：
 * 只在宿主提供 `webServer` 时把 `/api/tool-gateway/*` 路由挂上去；缺失时静默跳过。
 * 网关服务 `toolGateway` 在每次请求时非 strict 探测，因此 host 插件晚加载或卸载都不会让桥崩溃。
 */
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type { GatewayServiceFace } from './service.js'
import {
  createBridge,
  normalizeBridgeConfig,
  registerBridge,
  type BridgeConfig,
  type WebServerFace,
} from './routes.js'

export {
  API_BASE,
  DEFAULT_BRIDGE_CONFIG,
  WORKSPACES_BASE,
  bridgeRoutes,
  createBridge,
  normalizeBridgeConfig,
  registerBridge,
} from './routes.js'
export type { Bridge, BridgeConfig, BridgeDeps, WebRoute, WebServerFace } from './routes.js'
export {
  TokenBucket,
  computeEtag,
  ifNoneMatch,
  parseIfMatch,
  readJsonBody,
  revisionEtag,
} from './http.js'

/** Cordis 插件名。 */
export const name = 'dsh-tool-gateway-client'

/**
 * 硬依赖仅 `tools`：与 DSH 宿主插件调度保持一致（宿主 tools 服务在所有 profile 都存在），
 * 确保 apply 时 webServer 已就绪；webServer / toolGateway 仍是可选能力，缺失时静默降级。
 */
export const inject = ['tools'] as const

/** 桥插件配置 Schema（与 04 §6.1 对齐；未列出字段走默认值）。 */
export const Config: Schema<Record<string, unknown>> = Schema.object({
  enabled: Schema.boolean().default(true).description('是否启用面板 HTTP 桥'),
  maxBodyBytes: Schema.number().default(262144).description('请求体字节上限（1024..4MiB）'),
  timeoutMs: Schema.number().default(60000).description('单请求处理超时（100..120000ms）'),
  writeRatePerSec: Schema.number().default(10).description('写路由令牌桶速率（次/秒）'),
  writeRateBurst: Schema.number().default(20).description('写路由令牌桶突发容量'),
  readRatePerSec: Schema.number().default(50).description('读路由令牌桶速率（次/秒）'),
  readRateBurst: Schema.number().default(100).description('读路由令牌桶突发容量'),
})

interface HostContext {
  get?: (name: string, strict?: boolean) => unknown
  effect?: (factory: () => (() => void) | void, label?: string) => unknown
  logger?: { info?: (message: string) => void; warn?: (message: string) => void }
  webServer?: WebServerFace
  toolGateway?: GatewayServiceFace
  [key: string]: unknown
}

function readOptional<T>(ctx: HostContext, key: string): T | undefined {
  try {
    if (typeof ctx.get === 'function') {
      const viaGet = ctx.get(key, false)
      if (viaGet !== undefined && viaGet !== null) return viaGet as T
    }
  } catch {
    // 非 strict 探测失败按缺失处理
  }
  const direct = ctx[key]
  return direct === undefined || direct === null ? undefined : (direct as T)
}

function webServerOf(ctx: HostContext): WebServerFace | undefined {
  const ws = readOptional<WebServerFace>(ctx, 'webServer')
  return ws && typeof ws.register === 'function' ? ws : undefined
}

function serviceOf(ctx: HostContext): GatewayServiceFace | null {
  const svc = readOptional<GatewayServiceFace>(ctx, 'toolGateway')
  return svc && typeof svc === 'object' && typeof svc.status === 'function' ? svc : null
}

/** Cordis 入口：挂载 10 条注册项（9 exact + 1 workspaces prefix），覆盖 15 条逻辑路由。 */
export function apply(ctx: Context, rawConfig: unknown): void {
  const host = ctx as unknown as HostContext
  try {
    const cfg: BridgeConfig = normalizeBridgeConfig(rawConfig)
    if (!cfg.enabled) return
    const webServer = webServerOf(host)
    if (!webServer) return
    const mount = (): (() => void) => {
      const bridge = createBridge({ getService: () => serviceOf(host), config: cfg })
      const disposeRoutes = registerBridge(webServer, bridge)
      return () => {
        disposeRoutes()
      }
    }
    if (typeof host.effect === 'function') {
      host.effect(mount, 'dsh-tool-gateway-client: routes')
    } else {
      mount()
    }
  } catch (err) {
    try {
      host.logger?.warn?.(
        `[dsh-tool-gateway-client] mount skipped: ${String((err as Error)?.message ?? err).slice(0, 120)}`,
      )
    } catch {
      // ignore
    }
  }
}

const plugin = { name, inject, Config, apply }
export default plugin
