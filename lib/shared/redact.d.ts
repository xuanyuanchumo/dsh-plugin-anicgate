export declare function redactText(input: unknown, maxLen?: number): string;
/** 仅保留键名安全的短字符串（日志字段/事件名用）。 */
export declare function safeToken(input: string, maxLen?: number): string;
