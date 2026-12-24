/**
 * v1.33：宿主插件归属采集纯工具域（从 host/plugin-owners.ts 拆分）。
 * 承载插件 ID 归一化、注释剥离、fiber 标签/源码/导出命名空间收集、候选聚合与上限控制；
 * 全程只读宿主对象，任意字段缺失/抛错/超大输入安全降级。
 */
import type { HostFiberLike, HostLoaderEntryLike } from './owner-types.js';
export declare const MAX_CANDIDATES = 400;
export declare const MAX_CANDIDATES_TOTAL = 600;
/** 把 loader entry 的模块名归一成稳定的插件 ID；非包名（cordis:* / 路径）返回空串。 */
export declare function normalizePluginId(moduleName: unknown): string;
/**
 * 轻量剥离 JS 行/块注释（保留字符串与模板字面量），避免注释里提到的外部工具名被误判为归属证据。
 * 线性扫描、容错：不是完整解析器，异常输入只影响自身语料。
 */
export declare function stripComments(source: string): string;
export interface MutableCandidate {
    pluginId: string;
    entryId: string;
    registerCount: number;
    labels: string[];
    corpus: string;
    seenFibers: Set<unknown>;
    seenUids: Set<number>;
    seenNamespaces: Set<unknown>;
}
export declare function entryIdentity(entry: HostLoaderEntryLike): {
    entryId: string;
    moduleName: string;
    pluginId: string;
} | null;
export declare function mergeFiber(candidate: MutableCandidate, fiber: HostFiberLike | null | undefined, entry: HostLoaderEntryLike): void;
