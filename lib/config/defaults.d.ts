import type { Config, PersistenceConfig } from '../config.js';
/** 内置中英同义词表（标签 → 同义词；每项最多 16 词；用于动态推断未纳管工具与消息打分）。 */
export declare const DEFAULT_SYNONYMS: Readonly<Record<string, readonly string[]>>;
export declare const DEFAULT_PERSISTENCE: PersistenceConfig;
export declare const DEFAULT_CONFIG: Config;
