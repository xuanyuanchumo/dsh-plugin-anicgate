/** UTF-16 code unit 比较（禁用 localeCompare，保证跨 locale 确定性）。 */
export declare function cmpStr(a: string, b: string): number;
export declare function dedupe<T>(items: readonly T[]): T[];
export declare function clamp01(n: number): number;
export declare function round2(n: number): number;
export declare function sameStringSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean;
export declare function diffSet(prev: readonly string[] | null, next: readonly string[]): {
    added: string[];
    removed: string[];
};
