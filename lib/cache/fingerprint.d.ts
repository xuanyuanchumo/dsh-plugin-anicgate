/** token 估算：ceil(CJK 数 × 1.0 + 非 CJK 数 / 3.5)（03 §5.1）。 */
export declare function estimateTokens(text: string): number;
export interface DefDigestInput {
    name: string;
    description: string;
    parameters: unknown;
    keywords: readonly string[];
    /** v1.8：宿主 guidance 文本计入定义摘要（缺省为空串，保持旧调用兼容）。 */
    guidance?: string | null;
    deferLoading?: boolean;
}
/** 工具定义摘要（64 bit，16 位 hex）。 */
export declare function defDigest(input: DefDigestInput): string;
/** 可见集合指纹（128 bit，32 位 hex）：inputs 必须已按 name 升序。 */
export declare function fingerprint(pool: {
    byName: ReadonlyMap<string, {
        defDigest: string;
    }>;
}, visibleSorted: readonly string[]): string;
/** 估算单个工具定义的 token（v1.8：guidance 可读时累加，对应 11 §3.1）。 */
export declare function estimateToolTokens(input: {
    name: string;
    description: string;
    parameters: unknown;
    guidance?: string | null;
}): number;
