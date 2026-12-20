import type { AuditEvent } from '../contracts.js';
export interface AuditOptions {
    now: () => number;
    maxEntries: () => number;
    retentionDays: () => number;
    onEvent?: (event: AuditEvent) => void;
}
/** 审计环形缓冲：有界（maxEntries）、按天过期（retentionDays）、敏感字段剥离。 */
export declare class AuditLog {
    private readonly opts;
    private items;
    private dropped;
    constructor(opts: AuditOptions);
    push(event: Omit<AuditEvent, 'ts'> & {
        ts?: number;
    }): AuditEvent;
    /** 最新在前；kind 可选前缀过滤。 */
    list(limit?: number, kind?: string): AuditEvent[];
    size(): number;
    droppedCount(): number;
}
