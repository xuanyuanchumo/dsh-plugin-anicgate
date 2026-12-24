/**
 * v1.30：按需发现（gateway_tools search/list）纯函数域（从 gateway/core.ts 拆分）。
 * 负责文本净化、查询词扩展与工具打分排序；会话级可发现性（禁止/范围/预设 universe）由核心以
 * `isDiscoverable` 回调注入，模块自身不读写会话存储。
 */
import type { GatewayToolSearchItem } from '../contracts.js';
import type { Config } from '../config.js';
import type { ToolRecord, PoolSnapshot } from '../model/types.js';
/** 去除控制字符并压缩空白，限长截断（发现结果描述净化）。 */
export declare function sanitizeDiscoverText(raw: string, max: number): string;
/** 查询词扩展：原始 token + 命中同义词组后的标签与词条（上限 64）。 */
export declare function expandQueryTerms(query: string, synonyms: Config['synonyms']): string[];
export interface DiscoverSearchInput {
    cfg: Config;
    pool: PoolSnapshot;
    visible: ReadonlySet<string>;
    query: string;
    limit: number;
    /** 会话级可发现性过滤（用户/工作空间禁止、PTC 直通、预设 universe）。 */
    isDiscoverable: (rec: ToolRecord) => boolean;
}
/** v1.20/v1.23：工具搜索打分排序（名称/标签/关键词/描述命中；稳定按名称升序兜底）。 */
export declare function searchDiscoverItems(input: DiscoverSearchInput): {
    items: GatewayToolSearchItem[];
    matched: number;
};
export interface DiscoverListInput {
    cfg: Config;
    pool: PoolSnapshot;
    visible: ReadonlySet<string>;
    limit: number;
    isDiscoverable: (rec: ToolRecord) => boolean;
}
/** v1.20：按插件/名称稳定排序的全部可发现工具（无关键词）。 */
export declare function listDiscoverItems(input: DiscoverListInput): {
    items: GatewayToolSearchItem[];
    total: number;
};
