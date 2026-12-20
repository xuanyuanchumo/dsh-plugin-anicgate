/** token 估算：ceil(CJK 数 × 1.0 + 非 CJK 数 / 3.5)（03 §5.1）。 */
export declare function estimateTokens(text: string): number;
/** 工具定义摘要（64 bit，16 位 hex）。 */
export declare function defDigest(input: {
    name: string;
    description: string;
    parameters: unknown;
    keywords: readonly string[];
}): string;
/** 可见集合指纹（128 bit，32 位 hex）：inputs 必须已按 name 升序。 */
export declare function fingerprint(pool: {
    byName: ReadonlyMap<string, {
        defDigest: string;
    }>;
}, visibleSorted: readonly string[]): string;
/** 估算单个工具定义的 token（不含 guidance）。 */
export declare function estimateToolTokens(input: {
    name: string;
    description: string;
    parameters: unknown;
}): number;
