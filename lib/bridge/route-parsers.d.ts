/**
 * v1.33：HTTP 桥请求参数解析纯域（从 bridge/route-table.ts 拆分）。
 * 承载工具名/limit/审计过滤/会话索引解析、手动 unlock/deny/undeny 端点工厂；
 * 只做白名单校验与错误码抛出（GW-E-601/GW-E-504/GW-E-604），不访问宿主服务状态。
 */
import type { AuditQuery } from '../contracts.js';
import type { GatewayServiceFace } from './service.js';
import { type EndpointDef } from './route-types.js';
export declare const POOL_STATES: Set<string>;
export declare function asObject(body: unknown): Record<string, unknown>;
export declare function parseToolName(raw: unknown): string;
export declare function parseLimit(url: URL, def: number, max: number): number;
export declare function parseAuditFilters(url: URL): AuditQuery;
export declare function resolveSession(service: GatewayServiceFace, raw: string | null): string | undefined;
export declare function sessionQuery(url: URL): string | null;
export declare function makeManualHandler(kind: 'unlock' | 'deny' | 'undeny'): EndpointDef;
