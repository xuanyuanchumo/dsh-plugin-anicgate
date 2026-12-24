/**
 * v1.30：gateway_tools 命令域（从 gateway/core.ts 的 runGatewayTools 拆分）。
 * 负责参数校验与 search/list/status/activate/deactivate 五个动作的编排；
 * 会话/视图/可见集/发现/手动解锁重算/指标审计由 `GatewayToolsCommandHost` 注入，模块不直接依赖 GatewayCore。
 * 失败以值返回（不抛出）；严格校验参数键；激活遵守 manual/denied/scope/suspended/预算约束。
 */
import type { GatewayToolSearchItem, GatewayToolsResult } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
import type { SessionEntry } from '../session/session.js';
import type { WorkspaceView } from '../workspace/types.js';
export interface DiscoveryOutcome {
    resultKind: 'ok' | 'partial' | 'refused';
    requested: number;
    changed: number;
    tools: string[];
    viewIndex?: string;
}
export interface GatewayToolsCommandHost {
    cfg: Config;
    pool: PoolSnapshot;
    sessionOf(agentId: string | undefined): SessionEntry | undefined;
    viewOf(agentId: string): WorkspaceView | null;
    visible(entry: SessionEntry, view: WorkspaceView | null): ReadonlySet<string>;
    isInSessionUniverse(entry: SessionEntry, name: string): boolean;
    search(entry: SessionEntry | undefined, query: string, limit: number): {
        items: GatewayToolSearchItem[];
        matched: number;
    };
    list(entry: SessionEntry | undefined, limit: number): {
        items: GatewayToolSearchItem[];
        total: number;
    };
    reapplyAfterManual(entry: SessionEntry): void;
    onDiscovery(kind: 'activate' | 'deactivate', entry: SessionEntry, outcome: DiscoveryOutcome): void;
}
/** v1.30：gateway_tools 命令执行（语义与 v1.29 完全一致）。 */
export declare function runGatewayToolsCommand(host: GatewayToolsCommandHost, agentId: string | undefined, rawArgs: unknown): GatewayToolsResult;
