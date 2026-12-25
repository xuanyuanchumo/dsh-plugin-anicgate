/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：gateway_tools 命令、池/审计/配置视图、错误与生命周期收口。 */
import type { AuditEvent, AuditExportResult, AuditQuery, AuditQueryResult, DiagnosticsError, GatewayToolsResult, PoolEntry, PoolPluginsEnvelope } from '../contracts.js';
import { type HostPluginCatalog } from '../host/plugin-catalog.js';
import type { Decision, SessionState } from '../model/types.js';
import { type GatewayToolsCommandHost } from './tools-command.js';
import type { WorkspaceView } from '../workspace/types.js';
import { GatewayCorePolicy } from './core-policy.js';
export declare abstract class GatewayCoreService extends GatewayCorePolicy {
    /**
     * v1.20：gateway_tools 的执行入口（search/list/activate/status）。
     * 失败以值返回（不抛出）；严格校验参数键；激活遵守 manual/denied/scope/suspended/预算约束。
     */
    handleGatewayTools(agentId: string | undefined, rawArgs: unknown): GatewayToolsResult;
    /** v1.30：组装 gateway_tools 命令域宿主接口（拆分自 runGatewayTools，行为与 v1.29 一致）。 */
    protected toolsCommandHost(): GatewayToolsCommandHost;
    poolEntries(agentId?: string): PoolEntry[];
    /**
     * v1.19：更新宿主插件目录快照（只读替换；不重置工具池或会话状态）。
     * plugin-apply.ts 在初始化、tools/change 与插件清单变更事件后调用。
     */
    setHostPluginCatalog(catalog: HostPluginCatalog | null | undefined): void;
    /** 面板工具池插件目录：宿主已安装插件元数据 + 当前工具池分组计数（v1.19；v1.30 投影委托 pool-view）。 */
    poolPlugins(agentId?: string): PoolPluginsEnvelope;
    /** 会话短索引 → agentId（HTTP 桥内部用）。 */
    agentIdOfSessionIndex(index: string): string | null;
    /** 面板审计列表（最新在前；kind 前缀过滤）。 */
    auditEvents(limit?: number, kind?: string): AuditEvent[];
    /** v1.17：审计服务端查询（过滤/分页/统计/分面）。 */
    auditQuery(filter?: AuditQuery): AuditQueryResult;
    /** v1.17：审计导出（CSV/JSON，有界 + 公式注入防护）。 */
    auditExport(format: 'csv' | 'json', filter?: AuditQuery): AuditExportResult;
    /** 面板 GET /config：返回 revision 与生效配置的只读副本。 */
    getConfig(): {
        revision: number;
        config: Record<string, unknown>;
    };
    /**
     * 面板 PUT /config：If-Match 必须等于当前 revision（否则 GW-E-605）；
     * Schema 校验失败保留旧值并返回 GW-E-601；成功时 revision 递增。
     */
    updateConfig(patch: unknown, opts: {
        ifMatch: number;
    }): {
        ok: boolean;
        code?: string;
        errors?: string[];
        revision?: number;
        config?: Record<string, unknown>;
        warnings?: string[];
    };
    sessionIndexes(): string[];
    /**
     * v1.27：统一错误登记 —— 指标（errors_total{scope}）+ 脱敏日志（限流）+ 最近错误摘要（有界 32 组）。
     * 不保存 agentId、工作区路径或原始错误堆栈；调用方负责将业务审计事件另行写入 auditLog。
     */
    recordError(scope: string, err: unknown, code?: string): void;
    errorSummary(limit?: number): DiagnosticsError[];
    /** 持久化使用统计（dispose 时）。 */
    flushUsage(): Promise<void>;
    dispose(): Promise<void>;
    protected disposeWithinBudget(): Promise<void>;
    /** 测试辅助：当前会话内部状态（只读）。 */
    sessionState(agentId: string): SessionState | undefined;
    /** 测试辅助：最近一次决策。 */
    lastDecision(agentId: string): Decision | undefined;
    /** 测试辅助：某会话视图。 */
    sessionView(agentId: string): WorkspaceView | null;
    /** 测试辅助：关键词估算文本长度（保留导出用途）。 */
    estimateTokenText(text: string): number;
}
