import type { AuditEvent, AuditExportResult, AuditQuery, AuditQueryResult } from '../contracts.js';
export interface AuditOptions {
    now: () => number;
    maxEntries: () => number;
    retentionDays: () => number;
    onEvent?: (event: AuditEvent) => void;
    /** v1.25：审计数据集变化时通知 owner 防抖落盘。 */
    onChange?: () => void;
}
/** CSV 单元转义：RFC 4180 引号转义 + 电子表格公式注入防护（= + - @ 及制表/回车前导加 '）。 */
export declare function csvSafeCell(value: unknown): string;
/** 审计环形缓冲：有界（maxEntries）、按天过期（retentionDays）、敏感字段剥离、查询/分面/导出。 */
export declare class AuditLog {
    private readonly opts;
    private items;
    private dropped;
    private revision;
    private facetsCache;
    constructor(opts: AuditOptions);
    push(event: Omit<AuditEvent, 'ts'> & {
        ts?: number;
    }): AuditEvent;
    /** v1.25：从持久化状态恢复审计环形缓冲（重新按当前留存策略收敛，不触发 onChange）。 */
    restore(events: readonly AuditEvent[]): number;
    /** v1.25：导出全部审计事件副本（用于持久化）。 */
    allEvents(): AuditEvent[];
    /** 最新在前；kind 可选前缀过滤（向后兼容 v1.16 及更早）。 */
    list(limit?: number, kind?: string): AuditEvent[];
    private filtered;
    private stats;
    /** v1.17：服务端过滤/分页/统计/分面；分页上限 500，offset 上限 1e6。 */
    query(filter?: AuditQuery): AuditQueryResult;
    /** v1.26：分面仅随审计事件集合变化，按 revision 缓存避免每次面板轮询重扫全量事件。 */
    private facets;
    /** v1.17：有界导出（最多 5000 条，最新在前），CSV 已做公式注入防护与引号转义。 */
    exportAudit(format: 'csv' | 'json', filter?: AuditQuery): AuditExportResult;
    size(): number;
    droppedCount(): number;
}
