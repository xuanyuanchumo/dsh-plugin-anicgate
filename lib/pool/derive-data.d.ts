/**
 * v1.33：未纳管工具动态推断的词表数据域（从 pool/derive.ts 拆分）。
 * 仅承载描述关键词推断的通用停用词表与显式高风险动作词表；不含算法与配置依赖，便于独立审计/调优。
 */
/** 未纳管工具描述推断时忽略的通用英文词（减少关键词噪声与误触发）。 */
export declare const STOPWORDS: Set<string>;
/** 显式高风险动作词（按整词/词元匹配，避免 remove 误伤等）。 */
export declare const RISKY_TERMS: Set<string>;
