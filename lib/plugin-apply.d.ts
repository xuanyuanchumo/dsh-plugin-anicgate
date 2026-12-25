/** v1.36：插件宿主入口编排（从 index.ts 拆分）：工具采集、事件桥接、服务/内嵌工具注册、面板桥与优雅清理。 */
import type { Context } from '@deepseek-ai/cordis';
import type { Config } from './plugin-schema.js';
/**
 * 单包插件宿主入口：装配网关核心（宿主事件监听 + `toolGateway` 服务 + 可选 `gateway_status`）
 * 与同包内嵌面板桥（可选 webServer 的 19 条逻辑 `/api/tool-gateway/*` 路由）。
 * 所有宿主能力缺失都按能力探测降级；整个生命周期由单个 `ctx.effect` 统一清理。
 */
export declare function applyPlugin(ctx: Context, config: Config): void;
