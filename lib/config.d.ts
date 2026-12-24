export { DEFAULT_CONFIG, DEFAULT_SYNONYMS } from './config/defaults.js';
import type { Config } from './config/types.js';
export type { Config, PersistenceConfig, WorkspaceConfig } from './config/types.js';
/** v1.24：默认开放准入；仅显式 legacy-cap 保留旧硬上限语义。 */
export declare function isOpenAdmission(cfg: Pick<Config, 'admissionPolicy'>): boolean;
export interface ConfigResult {
    ok: boolean;
    config: Config;
    errors: string[];
}
/**
 * 校验并合并配置（未知字段拒绝；非法值不进入结果）。
 * `fallback` 用于热更新：`patch` 按嵌套对象浅合并到当前配置后统一校验。
 */
export declare function normalizeConfig(input: unknown, fallback?: Config): ConfigResult;
/** 将配置输出为可序列化的普通对象（用于 GET /config）。 */
export declare function exportConfig(config: Config): Record<string, unknown>;
