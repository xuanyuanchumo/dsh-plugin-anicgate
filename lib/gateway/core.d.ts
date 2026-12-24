import type { AuditEvent, AuditExportResult, AuditQuery, AuditQueryResult, DiagnosticsError, DiagnosticsSnapshot, GatewayStatus, GatewayToolsResult, HostWorkspaceSyncInfo, ManualResult, PoolEntry, PoolPluginsEnvelope, ToolExplain, ToolGatewayService, ToolManifest, WorkspaceDetail, WorkspacePatch, WorkspaceResolved, WorkspaceResult, WorkspaceSummary } from '../contracts.js';
import { type Config } from '../config.js';
import type { HostCapabilities, HostAdapter, ToolsScopeFace } from '../host/adapter.js';
import type { EventSubscribe } from '../host/adapter.js';
import type { HostWorkspaceSource } from '../host/workspace-source.js';
import { type HostPluginCatalog } from '../host/plugin-catalog.js';
import { AuditLog } from '../metrics/audit.js';
import { Metrics } from '../metrics/metrics.js';
import { StepBuffer } from '../metrics/steps.js';
import { GatewayLogger, type LogSink } from '../shared/logger.js';
import type { Decision, PoolSnapshot, SessionState } from '../model/types.js';
import { buildKeywords, PoolRegistry, type HostToolDef } from '../pool/pool.js';
import { SessionStore } from '../session/session.js';
import { sha256Hex } from '../cache/sha256.js';
import { WorkspaceManager } from '../workspace/manager.js';
import type { WorkspaceView } from '../workspace/types.js';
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
declare function agentKeyOf(agent: AgentLike | undefined): string;
/** v1.13：从 session/event 的 session 对象提取稳定 id（session.id 为 branded string）。 */
export declare function sessionIdOf(session: unknown): string | null;
/** 从宿主 pre-step 载荷提取幂等键：优先 stepKey，其次真实宿主的 turn:step。 */
export declare function deriveStepKey(payload?: Record<string, unknown>): string | null;
/** 从 UserMessage 列表提取纯文本（只取文本块；忽略工具参数值）。 */
export declare function extractMessageText(messages: unknown): {
    texts: string[];
    truncated: boolean;
};
/**
 * 网关核心编排：事件驱动、策略纯函数、宿主适配、审计与指标、工作空间策略。
 * 不依赖 Cordis 运行时（index.ts 负责事件接入），可脱离宿主在测试中驱动。
 */
export declare class GatewayCore implements ToolGatewayService {
    readonly apiVersion = "1.29.0";
    private cfg;
    readonly auditLog: AuditLog;
    readonly metrics: Metrics;
    /** v1.27：统一结构化日志（级别/脱敏/限流/环形缓冲）。 */
    readonly log: GatewayLogger;
    /** v1.27：步骤摘要环形缓冲与 churn 告警（GW-FR-011）。 */
    readonly stepBuffer: StepBuffer;
    private readonly errors;
    readonly pool: PoolRegistry;
    readonly sessions: SessionStore;
    readonly workspace: WorkspaceManager;
    private readonly adapter;
    private readonly now;
    private readonly toolsSource?;
    /** v1.22：宿主各 Agent Preset 作用域直接可见的工具名（由异步采集刷新）。 */
    private hostPresetTools;
    private hostRootTools;
    private readonly resolvePresetId?;
    /** v1.8：deferLoading 为观测能力位，观察到宿主工具声明后置 true。 */
    private capabilities;
    private readonly deferredSeen;
    private readonly guidanceUnreadableSeen;
    private readonly hostOn?;
    private readonly agentRefs;
    private readonly lastDecisions;
    private readonly views;
    /** v1.19：宿主已安装插件目录（由 index.ts 从 pluginInventory/bundles/loader 动态采集）。 */
    private hostPluginCatalog;
    private configRevision;
    private poolVersionChecked;
    /** v1.13：未观测到 tools/change 时的每步快照轮询兜底（GW-FR-001 / 12 A1，50 ms 节流）。 */
    private toolsChangeSeen;
    private toolsPollAt;
    private usageCounter;
    private inited;
    private cfgApplyHook?;
    private readonly configUpdatedHooks;
    private adapterDegraded;
    private degradedReason;
    private nextProbeAt;
    private probeAttempt;
    /** v1.10：生命周期静默门禁 —— dispose 后拒绝新任务，并等待在途任务/写盘收敛。 */
    private disposed;
    private disposePromise;
    private readonly pendingTasks;
    /** v1.25：状态持久化存储（stateDir 缺省时为 null，所有写盘路径自动降级为纯内存）。 */
    private readonly stateStore;
    /** v1.28：持久化存储实际完成加载尝试（成功或降级失败）；禁用态保持 false，支持运行期热启用后加载。 */
    private persistenceLoaded;
    private persistenceLoading;
    private stateStoreDegraded;
    private readonly disposeBudgetMs;
    private poolCacheTimer;
    constructor(opts?: GatewayCoreOptions);
    init(): Promise<void>;
    /**
     * v1.28：持久化加载入口（幂等，不抛错）。
     * - 禁用态直接返回且不置 loaded：运行期经 patchConfig 热启用时可再次进入并真正从磁盘加载；
     * - 并发调用复用同一在途 Promise，避免重复读盘/重复恢复。
     */
    private initPersistence;
    private loadPersistence;
    /** v1.25：审计/会话状态变化 → 防抖落盘（未加载完成前不写，避免覆盖磁盘旧状态）。 */
    private scheduleStatePersist;
    /** v1.25：池元数据/token 缓存变化 → 更新状态存储并防抖落盘。 */
    private schedulePoolCachePersist;
    private persistSessionEntry;
    /** v1.25：会话首次创建时尝试从持久化快照恢复状态（内存淘汰/热重载/重启续跑闭环）。 */
    private restoreSessionIfPossible;
    /** v1.10：冷启动预热/面板桥等待存储加载完成（幂等，不抛错）；v1.28：同时等待持久化热启用加载完成。 */
    ready(): Promise<void>;
    private track;
    config(): Config;
    configRevisionNumber(): number;
    /** 启动/热更新配置（内部：已校验）。 */
    applyNormalizedConfig(next: Config, revision: number): void;
    /**
     * v1.28：持久化配置热切换闭环。
     * - 禁用态 → 启用：异步加载磁盘状态（已存在的活跃会话以内存为准，不回盖）；
     * - 启用 → 禁用：先把已累积的脏状态尽力落盘一次，再停止后续写盘；
     * - cacheEnabled / auditEnabled 热开启：从已加载状态生效，避免必须重启。
     */
    private syncPersistenceConfig;
    /** v1.9：dispatch-proxy 尚未实现（v2.0 路线），执行层明确回退为 scope-restrict，避免状态与实际不一致。 */
    private effectiveModeOf;
    effectiveMode(): 'scope-restrict' | 'observe-only';
    /** 面板 PUT /config：合并→校验→应用；返回错误路径列表（失败不改动）。 */
    patchConfig(patch: unknown): {
        ok: boolean;
        errors: string[];
        config?: Config;
        warnings?: string[];
    };
    /** v1.9：订阅热更新后的配置（用于 statusToolEnabled 等需要动态注册/注销宿主能力的字段）。 */
    onConfigUpdated(fn: (next: Config, prev: Config) => void): () => void;
    declare(manifest: ToolManifest): () => void;
    reportAvailability(report: Parameters<PoolRegistry['reportAvailability']>[0]): () => void;
    reportAvailabilityBatch(reports: Parameters<PoolRegistry['reportAvailabilityBatch']>[0]): () => void;
    /** v1.13：index.ts 收到 tools/change 时标记事件通道已生效，关闭每步轮询兜底。 */
    noteToolsChange(): void;
    /** 宿主无 tools/change 或事件尚未到达时，按 50 ms 节流在 pre-step 比对一次池快照。 */
    private pollPoolIfDue;
    /**
     * v1.13：消费宿主 session/event(workspace-root/change) 提示位（GW-FR-023）。
     * 每步解析仍直接读取 workingDirectory/header.cwd 兜底；事件仅作下一步刷新标记与可观测计数。
     */
    onSessionEvent(session: unknown, event: unknown): void;
    /** 从宿主 tools.getAll() 拉取定义并重建池（异常保留旧快照）。 */
    refreshPoolFromTools(): PoolSnapshot;
    /**
     * v1.17：应用异步采集合并后的完整工具定义（根 ∪ 预设作用域 ∪ 活跃 Agent）。
     * index.ts 在启动/tools/change/agent 生命周期事件后调用；核心内部同步路径仍走 toolsSource 缓存。
     */
    applyToolDefs(defs: readonly HostToolDef[]): PoolSnapshot;
    /** v1.20：同步网关内部工具名（如 gateway_tools/gateway_status），始终优先常驻。 */
    setInternalTools(names: readonly string[]): void;
    /**
     * v1.22：更新宿主 Agent Preset → 作用域工具名映射（由 index.ts 异步采集后调用）。
     * 仅保留合法 presets id / 工具名并限制数量；映射变化时让会话在下一步按新作用域重算基础集。
     */
    setHostPresetTools(map: Record<string, readonly string[]> | null | undefined, rootTools?: readonly string[] | null): void;
    /** v1.22：宿主是否具备预设感知条件（注入了 preset 解析器或已有预设作用域映射）。 */
    private presetAwareActive;
    /**
     * v1.29：会话 Agent Preset 包含的官方工具集（最小常驻集锚点）。
     * - 优先取宿主采集的预设映射 `hostPresetTools[presetId]`（acquireScope 隔离作用域的工具名，已校验/去重/限长）；
     *   v1.29 修订：真实宿主 `acquireScope(presetId)` 的作用域会同时返回根级插件工具（第三方/社区插件、网关内部入口
     *   等，见 A/B 沙箱实测），因此必须剔除内部入口与根作用域 `hostRootTools`，只保留预设自身包含的官方工具集；
     * - 映射缺失但根作用域已知时，用「首次 restrict 前快照 − 根作用域 − 宿主豁免 − 内部入口」近似预设专属工具；
     * - 根作用域尚未采集（hostRootTools 为空）时保守返回空，避免把根级第三方插件工具误并入最小常驻集；
     *   随后 `setHostPresetTools` 会为首步前会话触发重预置补全。
     */
    private presetToolsetFor;
    /** v1.29：当前配置下是否启用「预设官方工具集作为最小常驻集」（open 准入 + progressive + 开关开启）。 */
    private presetToolsetBaseActive;
    /** v1.22：解析并更新会话预设 id；返回是否发生变化。 */
    private refreshSessionPreset;
    /** v1.23：进入 PTC 直通状态（只记一次指标与审计，幂等）。 */
    private markPtcBypass;
    /** v1.22：记录首次 restrict 前 Agent 真实可见工具（预设感知工作集锚点）。 */
    private captureSessionUniverse;
    /**
     * v1.23：判定会话是否为 PTC 投影（预设专属工具仅 `run_code` 程序入口）。
     * 只统计预设专属工具（排除内部入口、根作用域与宿主豁免工具），避免真实宿主同时存在的
     * `team_task_*` 根工具导致投影误判；优先使用宿主采集的预设映射，缺失时回退到预快照。
     */
    private isPtcProjection;
    /**
     * v1.22：计算会话预设真实作用域（供 resolveBase / 发现过滤 / 状态投影）。
     * 返回 null 表示不做预设过滤：
     * - 功能未启用或宿主未提供预设信息；
     * - PTC 投影（见 isPtcProjection；v1.23 起同时进入直通模式，不施加 restrict/guard）。
     * 返回空集合表示预设确实没有任何用户工具（如未配置搜索的 chat），内部入口仍由 resolveBase 保留。
     */
    private sessionUniverseFor;
    /** v1.22：工具是否在本会话预设作用域内（无作用域过滤时恒为真）。 */
    private isInSessionUniverse;
    /**
     * v1.22：宿主 `agent-preset/selected` 事件回调（会话在首次启动前切换/确认预设）。
     * 首步前若已按旧预设预置 restrict，则撤销后按新预设的全量可见工具重新捕获并预置。
     */
    onAgentPresetSelected(sessionId: string, presetId: string): void;
    /**
     * v1.20：宿主工具全集变化后（tools/change / 异步作用域采集完成），对已施加 restrict 的活跃会话
     * 立即重施约束。避免新注册工具在下一步前处于 deny 名单之外而泄漏可见；universeKey 去重防事件回环。
     */
    onHostToolsChanged(): void;
    /** v1.20：观测宿主定义中的 guidance 可读性与 deferLoading（首见记指标，不改变策略）。 */
    private observeHostDefs;
    private sweepPending;
    onPreStep(agent: AgentLike, payload?: Record<string, unknown>): Promise<void>;
    private runPreStep;
    /** 由 index.ts 在 agent/created 时调用（可选：提前挂 hook 并在首次模型请求前预置基础可见集）。 */
    onAgentCreated(agent: AgentLike): void;
    /** 记录施加 restrict 后仍可见的隐藏集合成员（host own/include 注册不受 restrict 约束）。 */
    private refreshHostExemptNames;
    /**
     * v1.21：在 agent/created 时预置首次模型请求的 restrict 可见集。
     * 宿主 Driver 在 agent/pre-step 之前就完成 ToolStep 捕获，因此只在 pre-step 施加 restrict
     * 会让每个新会话的第一次请求仍暴露全部工具（单轮问答零收益）。此处按当前池的 base ∪ 内部入口
     * 与工作空间视图预置首步约束并同步 activeSet/baseSet；首次 pre-step 仍以 steps===0 权威重算。
     * 任何失败只计数，不影响 agent 创建（由 pre-step 正常重试）。
     */
    private primeSessionRestriction;
    onAgentDisposed(agent: AgentLike): Promise<void>;
    private runAgentDisposed;
    /**
     * 配置热更新：保留现有视图快照（避免重启前权限空窗）、标记 base 重算、重挂 hook，
     * 并对 enabled=false / observe-only 立即恢复宿主约束。
     * v1.13：不再因任意 workspace 配置变化解冻快照或清空超预算标记；
     * next-session 语义由 frozenView 合并实现，预算状态在下一步按有效视图重算。
     */
    onConfigApplied(_workspaceChanged?: boolean, modeChanged?: boolean): void;
    private disposeAdapter;
    /** 降级/关闭/observe-only 时释放全部会话的宿主 restrict，避免残留约束。 */
    private restoreAllRestrictions;
    private scheduleDegradedProbe;
    /** 进入适配降级：切换 observe-only、释放既有约束、安排半开探测（60 s 起，倍增至 10 min）。 */
    private enterDegraded;
    private cleanupEntry;
    private attachAgent;
    private hiddenCallVerdict;
    private visibleCall;
    /**
     * v1.22：会话级工具调用频率计数与动态晋升。
     * - 计数表容量 128，按插入序淘汰最旧键；单工具计数封顶 1e6；
     * - 达 promoteAfterCalls 时，把作用域内、已注册、非 manual-only、非基础集常驻的工具加入
     *   `promotedTools` 并置 `needBaseResolve=true`，下一步 resolveBase 将其并入基础集（若配额未满）；
     * - 晋升后仍受用户/工作空间禁止、可用性与工作空间 scope 约束；只影响本会话，不写回配置。
     */
    private recordCallFrequency;
    private visibleSetOf;
    private hostUniverseKey;
    private denyKeyOf;
    private computeVisible;
    private readHostVisibleNames;
    /** E-03：校验上一步 restrict 效果；不匹配先重试一次，再次不匹配进入降级并等待半开探测。 */
    private verifyAppliedSet;
    private degradeProbeFailed;
    /** 半开探测：退避到期后重试 restrict；成功恢复并让其他会话下一步重施约束。 */
    private tryProbeDegraded;
    private applyVisibility;
    private readWorkspaceFact;
    private onWorkspaceCommitted;
    private entryOrError;
    unlock(agentId: string | undefined, toolName: string): ManualResult;
    deny(agentId: string | undefined, toolName: string): ManualResult;
    undeny(agentId: string | undefined, toolName: string): ManualResult;
    private reapplyAfterManual;
    evaluate(agentId: string): ManualResult;
    explain(agentId: string, toolName: string): ToolExplain | null;
    resolveWorkspace(agentId: string): WorkspaceResolved | null;
    listWorkspaces(): WorkspaceSummary[];
    /** v1.17：宿主工作区同步能力与数量。 */
    hostWorkspaceStatus(): HostWorkspaceSyncInfo;
    getWorkspace(index: string): WorkspaceDetail | null;
    putWorkspace(index: string, patch: WorkspacePatch, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    deleteWorkspace(index: string, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    actWorkspaceSuggestion(index: string, toolName: string, action: 'accept' | 'dismiss', opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    /** 保存前预览（纯计算，不落盘）。 */
    previewWorkspace(index: string, patch: unknown): {
        ok: boolean;
        message?: string;
        preview?: import('../contracts.js').WorkspacePreview;
    };
    private sanitizeDiscoverText;
    private expandQueryTerms;
    /** v1.20：会话级可发现性过滤——已用户/工作空间禁止或范围外的工具不出现在发现结果中，避免诱导无效激活。 */
    private isDiscoverableInSession;
    private searchGatewayTools;
    /**
     * v1.20：gateway_tools 的执行入口（search/list/activate/status）。
     * 失败以值返回（不抛出）；严格校验参数键；激活遵守 manual/denied/scope/suspended/预算约束。
     */
    handleGatewayTools(agentId: string | undefined, rawArgs: unknown): GatewayToolsResult;
    private runGatewayTools;
    status(agentId?: string): GatewayStatus;
    /** 面板工具池列表（pool + 会话状态视图）。 */
    poolEntries(agentId?: string): PoolEntry[];
    /**
     * v1.19：更新宿主插件目录快照（只读替换；不重置工具池或会话状态）。
     * index.ts 在初始化、tools/change 与插件清单变更事件后调用。
     */
    setHostPluginCatalog(catalog: HostPluginCatalog | null | undefined): void;
    /** 面板工具池插件目录：宿主已安装插件元数据 + 当前工具池分组计数（v1.19）。 */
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
    /** v1.27：完整诊断快照（GET /api/tool-gateway/diagnostics）。 */
    diagnostics(): DiagnosticsSnapshot;
    /** 持久化使用统计（dispose 时）。 */
    flushUsage(): Promise<void>;
    dispose(): Promise<void>;
    private disposeWithinBudget;
    /** 测试辅助：当前会话内部状态（只读）。 */
    sessionState(agentId: string): SessionState | undefined;
    /** 测试辅助：最近一次决策。 */
    lastDecision(agentId: string): Decision | undefined;
    /** 测试辅助：某会话视图。 */
    sessionView(agentId: string): WorkspaceView | null;
    /** 测试辅助：关键词估算文本长度（保留导出用途）。 */
    estimateTokenText(text: string): number;
}
export { agentKeyOf, buildKeywords };
export declare const __test: {
    sha256Hex: typeof sha256Hex;
};
