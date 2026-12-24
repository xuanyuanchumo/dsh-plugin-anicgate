/**
 * v1.33：配置字段校验/拾取纯域（从 config.ts 拆分）。
 * 承载白名单键检查（拒绝 __proto__/constructor/prototype 与未知字段）、基础类型拾取器、
 * workspace 与 bridge 分节校验；不读取热更新/持久化状态，不访问宿主。
 */
import { type BridgeConfig } from '../bridge/config.js';
import type { WorkspaceConfig } from './types.js';
export declare function isRecord(v: unknown): v is Record<string, unknown>;
export declare function checkKeys(obj: Record<string, unknown>, allowed: readonly string[], path: string, errors: string[]): void;
export declare function pickBool(v: unknown, fb: boolean, path: string, errors: string[]): boolean;
export declare function pickInt(v: unknown, fb: number, min: number, max: number, path: string, errors: string[]): number;
export declare function pickEnum<T extends string>(v: unknown, fb: T, allowed: readonly T[], path: string, errors: string[]): T;
export declare function pickStringArray(v: unknown, fb: string[], path: string, errors: string[], max?: number, pattern?: RegExp): string[];
export declare function pickKeywordMap(v: unknown, fb: Record<string, string[]>, path: string, errors: string[], maxKeys: number, maxWords: number, keyPattern?: RegExp, minWordLen?: number, wordPattern?: RegExp): Record<string, string[]>;
export declare function pickWorkspace(v: unknown, fb: WorkspaceConfig, path: string, errors: string[]): WorkspaceConfig;
export declare function pickBridge(raw: unknown, fallback: BridgeConfig | undefined, path: string, errors: string[]): BridgeConfig;
