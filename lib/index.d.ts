import type { Context } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
import { type Config as GatewayConfig } from './config.js';
/** Cordis 插件名：与包名、dsh-plugin.json#id、cordis.patch.yml#id 一致（DSH 单包插件规范）。 */
export declare const name = "dsh-plugin-anicgate";
/** 宿主 tools 是硬依赖；webServer / workingDirectory 由能力探测决定，缺失时逐面降级。 */
export declare const inject: readonly ['tools'];
/**
 * 单包插件根配置（与 Schemastery schema 同名；嵌套对象由 normalizeConfig 严格校验）。
 * 官方插件入口四件套之一：类型与 schema 值同时导出。
 */
export interface Config extends GatewayConfig {
}
/** 插件配置 Schema（网关核心字段 + 内嵌 `bridge` 面板桥子树；深层对象由 normalizeConfig 严格校验）。 */
export declare const Config: Schema<Config>;
/**
 * 单包插件宿主入口：装配网关核心（宿主事件监听 + `toolGateway` 服务 + 可选 `gateway_status`）
 * 与同包内嵌面板桥（可选 webServer 的 19 条逻辑 `/api/tool-gateway/*` 路由）。
 * 所有宿主能力缺失都按能力探测降级；整个生命周期由单个 `ctx.effect` 统一清理。
 */
export declare function apply(ctx: Context, config: Config): void;
