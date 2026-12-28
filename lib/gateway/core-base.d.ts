/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：核心状态、构造与持久化/初始化生命周期。 */
import type { BlockCode, DiagnosticsError, SessionToolsetOverrideView } from '../contracts.js';
import { type Config } from '../config.js';
import type { HostCapabilities, HostAdapter } from '../host/adapter.js';
import type { EventSubscribe } from '../host/adapter.js';
import { type HostPluginCatalog } from '../host/plugin-catalog.js';
import { AuditLog } from '../metrics/audit.js';
import { Metrics } from '../metrics/metrics.js';
import { StepBuffer } from '../metrics/steps.js';
import { GatewayLogger } from '../shared/logger.js';
import type { Decision, PoolSnapshot, SessionState } from '../model/types.js';
import { PoolRegistry, type HostToolDef } from '../pool/pool.js';
import { SessionStore, type SessionEntry } from '../session/session.js';
import { SessionToolsetStore } from '../session/toolset-store.js';
import { StateStore } from '../storage/state-store.js';
import { WorkspaceManager } from '../workspace/manager.js';
import type { WorkspaceView } from '../workspace/types.js';
import { type AgentLike, type GatewayCoreOptions } from './core-helpers.js';
export declare abstract class GatewayCoreBase {
    protected abstract primeSessionRestriction(entry: SessionEntry, agent: AgentLike): void;
    protected abstract onConfigApplied(workspaceChanged?: boolean, modeChanged?: boolean): void;
    protected abstract disposeAdapter(rt: SessionEntry['runtime']): void;
    protected abstract cleanupEntry(entry: SessionEntry, reason: 'disposed' | 'evicted'): void;
    protected abstract attachAgent(entry: SessionEntry, agent: AgentLike): void;
    protected abstract observeHostDefs(defs: readonly HostToolDef[]): void;
    protected abstract sweepPending(): void;
    protected abstract recordError(scope: string, err: unknown, code?: string): void;
    protected abstract flushUsage(): Promise<void>;
    protected abstract hiddenCallVerdict(agentId: string, name: string): {
        allow: boolean;
        reason?: string;
        code?: BlockCode;
    };
    /** v1.42：全局 tools/pre-execute 单监听入口，按 exec.agent 路由到实际会话。 */
    protected abstract handleHostPreExecute(exec: unknown, next: unknown): Promise<unknown>;
    protected abstract visibleCall(agentId: string, name: string): void;
    protected abstract visibleSetOf(state: SessionState, view: WorkspaceView | null, pool: PoolSnapshot): Set<string>;
    protected abstract hostUniverseKey(agent?: AgentLike, exempt?: ReadonlySet<string>, extraSeen?: ReadonlySet<string>): string;
    protected abstract denyKeyOf(visible: ReadonlySet<string>, allNames: readonly string[]): string;
    protected abstract readHostVisibleNames(agent: AgentLike): string[] | null;
    protected abstract verifyAppliedSet(agent: AgentLike, entry: SessionEntry): void;
    protected abstract tryProbeDegraded(agent: AgentLike, entry: SessionEntry, view: WorkspaceView | null): boolean;
    protected abstract applyVisibility(entry: SessionEntry, agent: AgentLike, view: WorkspaceView | null): boolean;
    protected abstract readWorkspaceFact(agent: AgentLike): {
        raw: string | null;
        source: 'workingDirectory' | 'sessionHeader' | 'none';
        hostId?: string;
    };
    protected abstract onWorkspaceCommitted(evt: {
        key: string;
        index: string | null;
        profile: unknown;
        tighten: boolean;
    }): void;
    readonly apiVersion = "1.42.0";
    protected cfg: Config;
    readonly auditLog: AuditLog;
    readonly metrics: Metrics;
    /** v1.27：统一结构化日志（级别/脱敏/限流/环形缓冲）。 */
    readonly log: GatewayLogger;
    /** v1.27：步骤摘要环形缓冲与 churn 告警（GW-FR-011）。 */
    readonly stepBuffer: StepBuffer;
    protected readonly errors: Map<string, DiagnosticsError>;
    readonly pool: PoolRegistry;
    readonly sessions: SessionStore;
    readonly workspace: WorkspaceManager;
    /** v1.39：会话级最小工具集覆盖存储（session-toolsets.json）。 */
    protected readonly sessionToolsets: SessionToolsetStore;
    protected readonly adapter: HostAdapter;
    protected readonly now: () => number;
    protected readonly toolsSource?: () => HostToolDef[];
    /** v1.22：宿主各 Agent Preset 作用域直接可见的工具名（由异步采集刷新）。 */
    protected hostPresetTools: Record<string, string[]>;
    protected hostRootTools: Set<string>;
    protected readonly resolvePresetId?: (agent: AgentLike) => string | null;
    /** v1.8：deferLoading 为观测能力位，观察到宿主工具声明后置 true。 */
    protected capabilities: HostCapabilities;
    protected readonly deferredSeen: Set<string>;
    protected readonly guidanceUnreadableSeen: Set<string>;
    protected readonly hostOn?: EventSubscribe;
    /** v1.42：插件级唯一全局 tools/pre-execute 订阅 disposer（hot reload/dispose 时释放）。 */
    protected hostPreExecuteDisposer: (() => void) | null;
    protected readonly agentRefs: Map<string, AgentLike>;
    protected readonly lastDecisions: Map<string, Decision>;
    protected readonly views: Map<string, WorkspaceView>;
    /** v1.19：宿主已安装插件目录（由 index.ts 从 pluginInventory/bundles/loader 动态采集）。 */
    protected hostPluginCatalog: HostPluginCatalog;
    protected configRevision: number;
    protected poolVersionChecked: number;
    /** v1.13：未观测到 tools/change 时的每步快照轮询兜底（GW-FR-001 / 12 A1，50 ms 节流）。 */
    protected toolsChangeSeen: boolean;
    protected toolsPollAt: number | null;
    protected usageCounter: number;
    protected inited: Promise<void> | null;
    protected cfgApplyHook?: (next: Config) => void;
    protected readonly configUpdatedHooks: Array<(next: Config, prev: Config) => void>;
    protected adapterDegraded: boolean;
    protected degradedReason: string | undefined;
    protected nextProbeAt: number;
    protected probeAttempt: number;
    /** v1.10：生命周期静默门禁 —— dispose 后拒绝新任务，并等待在途任务/写盘收敛。 */
    protected disposed: boolean;
    protected disposePromise: Promise<void> | null;
    protected readonly pendingTasks: Set<Promise<unknown>>;
    /** v1.25：状态持久化存储（stateDir 缺省时为 null，所有写盘路径自动降级为纯内存）。 */
    protected readonly stateStore: StateStore | null;
    /** v1.28：持久化存储实际完成加载尝试（成功或降级失败）；禁用态保持 false，支持运行期热启用后加载。 */
    protected persistenceLoaded: boolean;
    protected persistenceLoading: Promise<void> | null;
    protected stateStoreDegraded: 'none' | 'backup' | 'reset';
    protected readonly disposeBudgetMs: number;
    protected poolCacheTimer: ReturnType<typeof setTimeout> | null;
    constructor(opts?: GatewayCoreOptions);
    /** v1.42：释放插件级全局 pre-execute 监听，确保热重载/退出不留残余回调。 */
    protected disposeHostPreExecute(): void;
    /** v1.39：从独立覆盖存储读取会话 delta（不存在时返回继承默认 revision 0）。 */
    protected sessionOverrideOf(ref: string): SessionToolsetOverrideView;
    init(): Promise<void>;
    /**
     * v1.28：持久化加载入口（幂等，不抛错）。
     * - 禁用态直接返回且不置 loaded：运行期经 patchConfig 热启用时可再次进入并真正从磁盘加载；
     * - 并发调用复用同一在途 Promise，避免重复读盘/重复恢复。
     */
    protected initPersistence(): Promise<void>;
    protected loadPersistence(): Promise<void>;
    /** v1.25：审计/会话状态变化 → 防抖落盘（未加载完成前不写，避免覆盖磁盘旧状态）。 */
    protected scheduleStatePersist(): void;
    /** v1.25：池元数据/token 缓存变化 → 更新状态存储并防抖落盘。 */
    protected schedulePoolCachePersist(): void;
    protected persistSessionEntry(entry: SessionEntry): void;
    /** v1.25：会话首次创建时尝试从持久化快照恢复状态（内存淘汰/热重载/重启续跑闭环）。 */
    protected restoreSessionIfPossible(entry: SessionEntry): void;
    /** v1.10：冷启动预热/面板桥等待存储加载完成（幂等，不抛错）；v1.28：同时等待持久化热启用加载完成。 */
    ready(): Promise<void>;
    protected track<T>(task: Promise<T>): Promise<T>;
}
