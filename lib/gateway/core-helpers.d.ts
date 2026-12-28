/** v1.36：网关核心领域辅助（从 gateway/core.ts 拆分）：常量、选项/协议类型与纯文本/步键/超时工具。 */
import type { AuditEvent } from '../contracts.js';
import { type Config } from '../config.js';
import type { HostCapabilities, HostAdapter, ToolsScopeFace } from '../host/adapter.js';
import type { EventSubscribe } from '../host/adapter.js';
import type { HostWorkspaceSource } from '../host/workspace-source.js';
import { GatewayLogger, type LogSink } from '../shared/logger.js';
import { type HostToolDef } from '../pool/pool.js';
export declare const PROBE_BASE_MS = 60000;
export declare const PROBE_MAX_MS = 600000;
export declare const NON_DENIABLE: Set<string>;
export interface AgentLike {
    id?: string;
    sessionId?: string;
    session?: {
        id?: string;
        header?: {
            cwd?: string | null;
        };
    };
    ctx?: {
        tools?: ToolsScopeFace;
        get?: (name: string, strict?: boolean) => unknown;
    };
    options?: Record<string, unknown>;
    [key: string]: unknown;
}
/** v1.42：从宿主事件/执行载荷中提取真实 Agent（exec.agent、agent 或直接载荷）。 */
export declare function agentOfPayload(payload: unknown): AgentLike | null;
export interface GatewayCoreOptions {
    config?: unknown;
    now?: () => number;
    env?: NodeJS.ProcessEnv;
    homeDir?: string;
    adapter?: HostAdapter;
    toolsSource?: () => HostToolDef[];
    capabilities?: HostCapabilities;
    onAudit?: (event: AuditEvent) => void;
    /** 宿主事件订阅（Cordis ctx.on），用于挂载 `tools/pre-execute` 瀑布兜底。 */
    hostOn?: EventSubscribe;
    /** 配置热更新回调（面板 PUT /config 后由桥调用）。 */
    applyConfig?: (next: Config) => void;
    /** v1.16：跨官方 configEditor 热重载延续的初始配置修订号（默认 1，单测与单实例不变）。 */
    initialConfigRevision?: number;
    /** v1.17：DSH 宿主工作区只读来源（workspaceRegistry.list）。 */
    hostWorkspaces?: HostWorkspaceSource;
    /** v1.22：解析活跃 Agent 的 Agent Preset id（index.ts 注入 composedPreset/presetForSession）。 */
    resolvePresetId?: (agent: AgentLike) => string | null;
    /** v1.25：本地状态持久化目录（缺省不启用持久化；index.ts 传入 <DSH_HOME>/tool-gateway 或配置目录）。 */
    stateDir?: string;
    /** v1.26：dispose 总预算（默认 4000ms，低于宿主 10s 优雅退出窗口；超时后停止等待并继续/放行）。 */
    disposeBudgetMs?: number;
    /** v1.27：宿主日志 sink（info/warn/error/debug 可选，缺失时仅内部环形缓冲可见）。 */
    logSink?: LogSink;
    /** v1.27：外部注入的 GatewayLogger（测试或宿主复用同一 logger）。 */
    logger?: GatewayLogger;
}
/** v1.26：在限定时间内等待 promise 收敛；超时返回 timeout，不抛错且清理定时器。 */
export declare function settleWithin(promise: Promise<unknown>, ms: number): Promise<'settled' | 'timeout'>;
/** 纯 JSON 深拷贝：配置只读输出用（无 undefined / 无循环）。 */
export declare function cloneJson<T>(value: T): T;
export declare function agentKeyOf(agent: AgentLike | undefined): string;
/** v1.13：从 session/event 的 session 对象提取稳定 id（session.id 为 branded string）。 */
export declare function sessionIdOf(session: unknown): string | null;
/** 从宿主 pre-step 载荷提取幂等键：优先 stepKey，其次真实宿主的 turn:step。 */
export declare function deriveStepKey(payload?: Record<string, unknown>): string | null;
/** 从 UserMessage 列表提取纯文本（只取文本块；忽略工具参数值）。 */
export declare function extractMessageText(messages: unknown): {
    texts: string[];
    truncated: boolean;
};
export declare const DEFAULT_CAPS: HostCapabilities;
