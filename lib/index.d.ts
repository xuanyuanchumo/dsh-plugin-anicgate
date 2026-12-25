import type { Context } from '@deepseek-ai/cordis';
import type { Config as PluginConfig } from './plugin-schema.js';
export { Config } from './plugin-schema.js';
/** Cordis 插件名：与包名、dsh-plugin.json#id、cordis.patch.yml#id 一致（DSH 单包插件规范）。 */
export declare const name = "dsh-plugin-anicgate";
/** 宿主 tools 是硬依赖；webServer / workingDirectory 由能力探测决定，缺失时逐面降级。 */
export declare const inject: readonly ['tools'];
/** 单包插件宿主入口（v1.36：实现拆至 plugin-apply/plugin-host/plugin-internal-tools/plugin-schema）。 */
export declare function apply(ctx: Context, config: PluginConfig): void;
