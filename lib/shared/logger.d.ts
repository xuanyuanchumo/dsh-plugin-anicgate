export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export interface LogEntry {
    at: number;
    level: LogLevel;
    event: string;
    fields?: Record<string, string | number | boolean>;
    /** 上一个限流窗口内被抑制的同类日志条数。 */
    suppressed?: number;
}
export interface LogSink {
    debug?: (msg: string) => void;
    info?: (msg: string) => void;
    warn?: (msg: string) => void;
    error?: (msg: string) => void;
}
export interface LogStats {
    emitted: number;
    suppressed: number;
    dropped: number;
    byLevel: Record<LogLevel, number>;
}
export interface GatewayLoggerOptions {
    sink?: LogSink;
    now?: () => number;
    /** info/debug 是否转发到宿主 logger（warn/error 始终转发）。 */
    infoEnabled?: () => boolean;
    ringSize?: number;
    throttleWindowMs?: number;
    throttleMax?: number;
}
export declare class GatewayLogger {
    private readonly sink?;
    private readonly now;
    private readonly infoEnabled?;
    private readonly ringMax;
    private readonly throttleWindowMs;
    private readonly throttleMax;
    private readonly ring;
    private readonly buckets;
    private emitted;
    private suppressed;
    private dropped;
    private byLevel;
    constructor(opts?: GatewayLoggerOptions);
    get sinked(): boolean;
    log(level: LogLevel, event: string, fields?: Record<string, unknown>, opts?: {
        throttleKey?: string;
    }): void;
    debug(event: string, fields?: Record<string, unknown>, opts?: {
        throttleKey?: string;
    }): void;
    info(event: string, fields?: Record<string, unknown>, opts?: {
        throttleKey?: string;
    }): void;
    warn(event: string, fields?: Record<string, unknown>, opts?: {
        throttleKey?: string;
    }): void;
    error(event: string, fields?: Record<string, unknown>, opts?: {
        throttleKey?: string;
    }): void;
    recent(limit?: number): LogEntry[];
    stats(): LogStats;
    levelSummary(): Record<LogLevel, number>;
}
