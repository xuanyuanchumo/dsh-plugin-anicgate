/** v1.36：插件配置契约与 Schemastery Schema（从 index.ts 拆分，由 index.ts 重导出保持公开入口不变）。 */
import Schema from '@deepseek-ai/schemastery';
import type { Config as GatewayConfig } from './config.js';
/**
 * 单包插件根配置（与 Schemastery schema 同名；嵌套对象由 normalizeConfig 严格校验）。
 * 官方插件入口四件套之一：类型与 schema 值同时导出。
 */
export interface Config extends GatewayConfig {
}
/** 插件配置 Schema（网关核心字段 + 内嵌 `bridge` 面板桥子树；深层对象由 normalizeConfig 严格校验）。 */
export declare const Config: Schema<Config>;
