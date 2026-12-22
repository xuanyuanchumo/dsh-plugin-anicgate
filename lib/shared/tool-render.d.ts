/**
 * v1.20：工具输出 JSON 预算器——保证 render 文本始终是合法 JSON 且不超过字符上限。
 * 对 { items: [...] } 结构按二分裁剪条目并标记 truncated/rendered；其他结构退化为最小错误信封。
 */
export declare function renderJsonBounded(value: unknown, maxChars?: number): string;
