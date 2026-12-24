/**
 * C1/C2 公共契约：插件端与面板端只做类型导入（`dsh-plugin-anicgate/types`，对应标准导出键 `./types`）。
 * 本文件零宿主依赖、零 Node 依赖，可被浏览器类型检查引用。
 */
export type AvailabilityReason = 'PLUGIN_DISABLED' | 'SETUP_REQUIRED' | 'ENV_MISSING' | 'PERMISSION_DENIED' | 'SERVICE_DOWN' | 'WORKSPACE_SCOPE' | 'FILE_CONTEXT' | 'RATE_LIMITED' | 'UNKNOWN';
export interface ToolManifest {
    schemaVersion: 1;
    plugin: {
        id: string;
        version: string;
    };
    tool: {
        name: string;
    };
    tags: string[];
    /** 可选筛选关键词（1～8 个，2～24 字符，^[\p{L}\p{N}_-]+$）。 */
    keywords?: string[];
    hints?: {
        baseCandidate?: boolean;
        autoUnlock?: boolean;
        unlockPolicy?: 'auto' | 'manual';
    };
}
export interface ToolAvailability {
    toolName: string;
    available: boolean;
    reasonCode?: AvailabilityReason;
    reasonText?: string;
    revision: number;
    checkedAt: string;
}
/** v1.20：未纳管宿主工具的治理策略（progressive=默认动态渐进披露）。 */
export type UnmanagedPolicy = 'progressive' | 'pass-through' | 'deny';
export type WorkspaceMode = 'inherit' | 'custom';
export type WorkspaceToolState = 'pinned' | 'eligible' | 'denied';
export type AutoPullMode = 'off' | 'suggest' | 'auto';
export type WorkspaceSource = 'workingDirectory' | 'sessionHeader' | 'none';
export interface WorkspaceScope {
    restrict: boolean;
    allowPlugins: string[];
    allowTools: string[];
    allowTags: string[];
}
export interface WorkspaceProfile {
    schemaVersion: 1;
    key: string;
    roots: string[];
    displayName?: string;
    mode: WorkspaceMode;
    scope: WorkspaceScope;
    pinned: Array<{
        tool: string;
        source: 'manual' | 'adopted' | 'auto';
        since: number;
    }>;
    denied: Array<{
        tool: string;
        source: 'manual';
        since: number;
    }>;
    suppressed: Array<{
        tool: string;
        until: number;
        strikes: number;
    }>;
    suggestions: Array<{
        tool: string;
        calls: number;
        sessions: number;
        at: number;
    }>;
    autoPull: {
        mode: AutoPullMode;
    };
    revision: number;
    updatedAt: number;
}
export interface WorkspacePatch {
    displayName?: string;
    mode?: WorkspaceMode;
    scope?: WorkspaceScope;
    pinned?: string[];
    denied?: string[];
    autoPull?: {
        mode?: AutoPullMode;
    };
    clearSuppressed?: boolean;
}
export type WorkspaceConflictCode = 'WORKSPACE_PINNED_DENIED' | 'WORKSPACE_PINNED_OUT_OF_SCOPE' | 'WORKSPACE_PINNED_UNAVAILABLE' | 'WORKSPACE_PINNED_OVER_BUDGET' | 'TOOL_NOT_IN_POOL';
export interface WorkspaceConflict {
    tool: string;
    code: WorkspaceConflictCode;
}
export interface WorkspacePreview {
    pinnedCount: number;
    deniedCount: number;
    eligibleCount: number;
    /** v1.4：新会话 seed 工具数（pinned 生效集 ∪ base 可用集）。 */
    seedCount?: number;
    seedTokens: number;
    allTokens: number;
    savedRatio: number;
    conflicts: WorkspaceConflict[];
    /** v1.4：scope 中未匹配到池的插件 / 工具 / 标签（仅 restrict=true 时非空）。 */
    unmatched?: {
        plugins: string[];
        tools: string[];
        tags: string[];
    };
}
/** v1.17：DSH 宿主 workspaceRegistry 的只读投影（不修改宿主工作区记录）。 */
export interface HostWorkspaceMeta {
    id: string;
    title: string;
    sessionCount: number;
    createdAt?: string;
    updatedAt?: string;
}
/** v1.17：宿主工作区同步能力与数量（/workspaces 与 /status 共用）。 */
export interface HostWorkspaceSyncInfo {
    supported: boolean;
    synced: number;
}
/** v1.17：GET /workspaces 的 data（保留 workspaces 字段，新增 hostSync）。 */
export interface WorkspaceListEnvelope {
    workspaces: WorkspaceSummary[];
    hostSync: HostWorkspaceSyncInfo;
}
export interface WorkspaceSummary {
    index: string;
    displayName: string;
    pathTail: string;
    hostId?: string;
    configured: boolean;
    mode: WorkspaceMode;
    revision: number;
    sessionCount: number;
    pinnedCount: number;
    deniedCount: number;
    pendingSuggestions: number;
    /** v1.17：匹配到的 DSH 宿主工作区元数据（含宿主会话计数）。 */
    hostWorkspace?: HostWorkspaceMeta;
}
export interface WorkspaceDetailTool {
    name: string;
    pluginId: string | null;
    managed: boolean;
    available: boolean;
    tokens: number | null;
    tags: string[];
    state: WorkspaceToolState;
    eligibleByScope: boolean;
    /** v1.4：是否为常驻候选（config.baseTools ∪ hints.baseCandidate），供面板同构预览。 */
    baseCandidate?: boolean;
    /** v1.11：解锁策略（auto=可自动解锁，manual=仅手动解锁），供面板预览精确过滤 hint 候选。 */
    unlockPolicy?: 'auto' | 'manual';
    /** v1.20：未纳管工具按动态推断元数据纳管（progressive 模式）。 */
    inferred?: boolean;
    callsInWindow: number;
    sessionsInWindow: number;
    suggestion?: {
        calls: number;
        sessions: number;
    };
}
export interface WorkspaceDetail extends WorkspaceSummary {
    tools: WorkspaceDetailTool[];
    /** v1.4：当前生效的 scope（inherit 时为默认 {restrict:false}），供面板回显与展示。 */
    scope?: WorkspaceScope;
    /**
     * v1.10：档案实际保存的配置（即使 mode=inherit 也返回保留的 scope/pinned/denied），
     * 供面板精确回显与无丢失保存；未配置档案时省略。
     */
    saved?: {
        scope: WorkspaceScope;
        pinned: string[];
        denied: string[];
    };
    autoPull: {
        mode: AutoPullMode;
        effective: {
            minCalls: number;
            minSessions: number;
            windowDays: number;
            cooldownDays: number;
            maxPerWeek: number;
            idleDemoteDays?: number;
        };
    };
    preview: WorkspacePreview;
}
export interface WorkspaceResult {
    ok: boolean;
    code?: string;
    detail?: WorkspaceDetail;
    /** v1.12：DELETE 成功后目标条目已从索引消失（无活跃会话）时返回已删除档案摘要，保证响应形状稳定。 */
    summary?: WorkspaceSummary;
    /** 冲突时的当前 revision（GW-E-609 时返回，供面板刷新）。 */
    currentRevision?: number;
}
export interface WorkspaceResolved {
    index: string;
    mode: WorkspaceMode;
    source: WorkspaceSource;
    hostId?: string;
}
export interface ManualResult {
    ok: boolean;
    code?: string;
    activeSetSize?: number;
}
export type BlockCode = 'NOT_REGISTERED' | 'NOT_ACTIVE' | 'UNAVAILABLE' | 'USER_DENIED' | 'SUSPENDED' | 'UNMANAGED' | 'WORKSPACE_DENIED' | 'WORKSPACE_SCOPE_BLOCKED' | 'PRESET_SCOPE_BLOCKED' | 'MANUAL_ONLY' | 'STEP_CAP' | 'COOLDOWN' | 'BLOCKED_BY_MAX_ACTIVE' | 'BLOCKED_BY_TOKEN_BUDGET' | 'AUTO_UNLOCK_DISABLED' | 'FILTER_DISABLED';
export interface ToolExplain {
    tool: string;
    inPool: boolean;
    managed: boolean;
    baseCandidate: boolean;
    /** v1.20：未纳管但处于 progressive 动态托管时，标签/关键词来自动态推断。 */
    inferred?: boolean;
    state: 'active' | 'suspended' | 'denied' | 'absent' | 'unknown';
    unlock?: {
        triggerRank: number;
        score: number;
        signals: {
            kind: string;
            weight: number;
        }[];
    };
    blocked?: {
        code: string;
        hint: string;
    };
    nextStepHint: string;
}
export type AdapterMode = 'scope-restrict' | 'dispatch-proxy' | 'observe-only';
export type ReasonType = 'session_init' | 'base_union' | 'base_restore' | 'auto_unlock' | 'feedback_unlock' | 'manual_unlock' | 'manual_deny' | 'manual_undeny' | 'suspended_unavailable' | 'tool_unregistered' | 'mode_switched' | 'restore' | 'session_evicted' | 'workspace_seed' | 'workspace_reconcile' | 'workspace_switch' | 'unmanaged_reconcile' | 'preset_reconcile';
export interface Reason {
    type: ReasonType;
    tool?: string;
    score?: number;
    detail?: string;
}
export interface Blocked {
    name: string;
    code: string;
}
export interface GatewayStatus {
    gateway: {
        version: string;
        apiVersion: string;
        enabled: boolean;
        mode: AdapterMode;
        /** v1.20：未纳管工具治理策略（progressive 默认按需披露全部宿主工具）。 */
        unmanagedPolicy?: UnmanagedPolicy;
        /** v1.24：准入策略（open 默认无数量/token 硬上限；legacy-cap 为显式兼容模式）。 */
        admissionPolicy?: 'open' | 'legacy-cap';
        /** v1.9：实际执行模式（dispatch-proxy 为 v2.0 预留，当前回退为 scope-restrict）。 */
        effectiveMode?: 'scope-restrict' | 'observe-only';
        degraded: boolean;
        degradedReason?: string;
        degradedRetryInMs?: number;
        configRevision: number;
        workspaces?: {
            total: number;
            configured: number;
            degraded: null | 'backup' | 'reset';
            /** v1.17：宿主 workspaceRegistry 是否可用及已同步的宿主工作区数量。 */
            hostSupported?: boolean;
            hostSynced?: number;
        };
        /** v1.25：本地状态持久化观测（会话快照/元数据缓存/审计）。 */
        persistence?: {
            configured: boolean;
            enabled: boolean;
            loaded: boolean;
            degraded: 'none' | 'backup' | 'reset';
            cacheEnabled: boolean;
            auditEnabled: boolean;
            snapshots: number;
            /** v1.26：持久化写盘统计（单飞合并、耗时与体量观测）。 */
            writes?: number;
            writeFailures?: number;
            coalesced?: number;
            lastWriteMs?: number;
            bytes?: number;
        };
        /** v1.27：最近错误摘要（最多 5 条，跨会话聚合；完整诊断见 GET /diagnostics）。 */
        errors?: DiagnosticsError[];
        capabilities: {
            restrict: boolean;
            guard: boolean;
            preExecute: boolean;
            toolsChange: boolean;
            preStep: boolean;
            getAll: boolean;
            schemas: boolean;
            rootRead: boolean;
            deferLoading: boolean;
            tokenCounter: boolean;
            webServer: boolean;
            workingDirectory: boolean;
            /** v1.17：宿主 agentPresets.acquireScope/list 可用于枚举预设作用域工具。 */
            agentPresets?: boolean;
            /** v1.17：宿主 workspaceRegistry.list 可用于读取同步工作区。 */
            workspaceRegistry?: boolean;
        };
    };
    pool: {
        total: number;
        available: number;
        managed: number;
        unmanaged: number;
        pending: number;
        overflow: number;
        /** v1.24：历史字段；v1.25 起不再截断工具，恒为空数组。 */
        overflowNames?: string[];
        /** v1.25：有效池容量；null 表示不设上限；正数为动态扩容后的软容量。 */
        capacity?: number | null;
        /** v1.25：工具数超过配置软容量后是否已自动扩容。 */
        capacityExpanded?: boolean;
        /** v1.25：池元数据 TTL-LRU 缓存统计。 */
        cache?: {
            hits: number;
            misses: number;
            expired: number;
            evictions: number;
            size: number;
            capacity: number;
        };
        tokenEstimateTotal: number;
        /** v1.20：当前策略下默认可见集（base/内部工具；pass-through 含全部未纳管）的 token 估算。 */
        baseTokenEstimate?: number;
        /** v1.20：相对全量工具定义，默认可见集预计节省的 token（≥0）。 */
        estimatedTokenSaved?: number;
        /** v1.20：宿主声明 deferLoading 的工具数（观测值，不改变策略）。 */
        deferLoading?: number;
        /** v1.17：按 pluginId（含未归属分组）统计的插件分组数。 */
        plugins?: number;
    };
    sessions: Array<{
        index: string;
        startedAt: number;
        steps: number;
        activeCount: number;
        workspaceIndex?: string;
        /** v1.25：本次运行是否由磁盘会话快照冷恢复。 */
        restored?: boolean;
    }>;
    session: null | {
        index: string;
        baseSet: string[];
        pinnedSnapshot?: string[];
        activeSet: string[];
        suspended: string[];
        denied: string[];
        workspace?: null | {
            index: string;
            mode: WorkspaceMode;
            source: WorkspaceSource;
            pinnedCount: number;
            deniedCount: number;
            reconciledRevision: number | null;
        };
        overBudget: boolean;
        candidateHint?: string[];
        fingerprint: string;
        cacheHitStreak: number;
        fingerprintChanges: number;
        cooldownRemaining: number;
        tokenEstimate: number;
        /** v1.20：本会话实际可见工具数（含内部工具与 pass-through 未纳管）。 */
        visibleCount?: number;
        /** v1.24：模型实际可见工具数（visibleCount + 宿主强制可见豁免工具；用于核对请求头工具数）。 */
        modelVisibleCount?: number;
        /** v1.24：宿主强制可见但不在网关活跃集的豁免工具数（如 CUA own/include 工具）。 */
        hostExemptVisibleCount?: number;
        /** v1.24：宿主强制可见豁免工具名（最多 64 个，供面板与诊断）。 */
        hostExemptVisibleNames?: string[];
        /** v1.24：按需激活来源计数（显式 activate / 隐藏调用反馈 / 基础集）。 */
        activationSources?: {
            base: number;
            manual: number;
            feedback: number;
        };
        /** v1.24：本会话准入策略（open 时 budgetTools/budgetTokens 仅作观测参考）。 */
        admissionPolicy?: 'open' | 'legacy-cap';
        /** v1.24：预算是否强制执行（open=false，legacy-cap=true）。 */
        budgetEnforced?: boolean;
        /** v1.20：本会话实际可见工具定义的 token 估算。 */
        visibleTokens?: number;
        /** v1.20：相对全量工具定义的 token 节省比例（0..1）。 */
        tokenSavedRatio?: number;
        /** v1.22：会话解析到的 Agent Preset id（未解析时省略）。 */
        presetId?: string;
        /** v1.22：该 Preset 作用域内真实可见工具数（不含内部入口；无法解析时省略）。 */
        presetToolCount?: number;
        /** v1.29：会话 Agent Preset 包含的官方工具集规模（不含网关内部入口；无法解析时省略）。 */
        presetToolsetCount?: number;
        /** v1.29：是否启用「预设官方工具集作为最小常驻集」（open 准入 + progressive + 开关开启且非 PTC 直通）。 */
        presetToolsetApplied?: boolean;
        /** v1.29：预设官方工具集中已进入基础集且当前活跃（可见）的数量。 */
        presetToolsetBaseCount?: number;
        /** v1.22：调用频率晋升的动态常驻工具（已进入 baseSet）。 */
        promotedTools?: string[];
        /** v1.22：本步生效的动态预算（工具数 / Token，受静态上限约束，含 PTC 放宽；open 模式下仅作观测参考）。 */
        budgetTools?: number;
        budgetTokens?: number;
        /** v1.22：预算是否由动态模型计算（false 表示固定静态上限或 open 观测参考）。 */
        budgetDynamic?: boolean;
        /** v1.23：PTC 投影会话直通模式（不施加 restrict/guard；状态供面板解释）。 */
        ptcBypass?: boolean;
        steps: number;
        lastChange: null | {
            step: number;
            reasons: Reason[];
            blocked: Blocked[];
            at: number;
        };
    };
}
export interface PoolEntry {
    name: string;
    managed: boolean;
    available: boolean;
    reasonCode?: string;
    tokens: number | null;
    tags: string[];
    baseCandidate: boolean;
    state: 'active' | 'suspended' | 'denied' | 'absent' | 'manual';
    /** v1.10：state='denied' 时的来源（user=手动禁用，workspace=工作空间策略禁止）。 */
    deniedBy?: 'user' | 'workspace';
    pluginId: string | null;
    /** v1.20：未纳管工具在 progressive 模式下由动态推断纳管（标签/关键词/风险推断）。 */
    inferred?: boolean;
}
/** v1.19：宿主本地化文本（zh/en，UI 按当前语言回退）。 */
export interface LocalizedPluginText {
    zh?: string;
    en?: string;
}
export type PoolPluginPhase = 'active' | 'loading' | 'pending' | 'failed' | 'unloading' | null;
export type PoolPluginOrigin = 'official' | 'installed' | 'runtime' | 'preset';
/** v1.19：工具池插件目录条目（来自宿主插件清单，结合当前工具池计数）。 */
export interface PoolPluginInfo {
    pluginId: string;
    title: LocalizedPluginText;
    description?: LocalizedPluginText;
    version?: string;
    /** 宿主提供的 base64 image data URL（服务端已白名单校验与截断）。 */
    icon?: string;
    enabled: boolean;
    phase: PoolPluginPhase;
    origin: PoolPluginOrigin;
    installed: boolean;
    /** 包含该插件的 Agent Preset id 列表（最多 8 个）。 */
    presets?: string[];
    toolCount: number;
    availableCount: number;
    managedCount: number;
}
/** GET /pool/plugins 的 data：宿主已安装插件目录与工具池分组元数据。 */
export interface PoolPluginsEnvelope {
    supported: boolean;
    sources: string[];
    capturedAt: number;
    hostPluginTotal: number;
    hostPluginActive: number;
    hostPluginInstalled: number;
    unownedCount: number;
    plugins: PoolPluginInfo[];
}
export interface AuditEvent {
    ts: number;
    kind: string;
    actor: 'policy' | 'user' | 'guard' | 'system';
    tool?: string;
    reasonCode?: string;
    workspace?: string;
    detail?: Record<string, string | number | boolean>;
}
/** v1.20：gateway_tools 发现/激活入口的检索条目（描述截断、无参数 schema 泄漏）。 */
export interface GatewayToolSearchItem {
    name: string;
    pluginId: string | null;
    description: string;
    tags: string[];
    active: boolean;
    available: boolean;
    manual: boolean;
}
export interface GatewayToolActivationItem {
    name: string;
    ok: boolean;
    code: 'ACTIVATED' | 'ALREADY_ACTIVE'
    /** v1.24：显式释放成功 / 工具原本未激活。 */
     | 'DEACTIVATED' | 'ALREADY_INACTIVE'
    /** v1.24：内部入口工具（gateway_tools/gateway_status）不可释放。 */
     | 'INTERNAL_PROTECTED' | 'NOT_REGISTERED' | 'UNAVAILABLE' | 'USER_DENIED' | 'WORKSPACE_DENIED' | 'WORKSPACE_SCOPE_BLOCKED' | 'MANUAL_ONLY' | 'SUSPENDED' | 'UNMANAGED' | 'BLOCKED_BY_MAX_ACTIVE' | 'BLOCKED_BY_TOKEN_BUDGET'
    /** v1.22：工具不在当前会话 Preset 的真实可见作用域内（激活无意义）。 */
     | 'PRESET_SCOPE_BLOCKED';
    queued?: boolean;
}
export interface GatewayToolsResult {
    ok: boolean;
    action: string;
    error?: {
        code: string;
        message: string;
    };
    policy?: UnmanagedPolicy;
    items?: GatewayToolSearchItem[];
    total?: number;
    activeCount?: number;
    visibleCount?: number;
    modelVisibleCount?: number;
    hostExemptVisibleCount?: number;
    /** v1.24：total 表示命中/可发现总数；超过 limit 时 truncated=true。 */
    truncated?: boolean;
    results?: GatewayToolActivationItem[];
    note?: string;
}
/** v1.17：审计查询过滤（全部可选；服务端做长度/范围收敛）。 */
export interface AuditQuery {
    kind?: string;
    tool?: string;
    actor?: AuditEvent['actor'];
    workspace?: string;
    reasonCode?: string;
    /** 跨 kind/tool/actor/workspace/reasonCode/detail 的大小写不敏感子串搜索。 */
    q?: string;
    /** 起始时间戳（ms，含）；非法值被忽略。 */
    since?: number;
    /** 截止时间戳（ms，含）；非法值被忽略。 */
    until?: number;
    offset?: number;
    limit?: number;
    /** 默认 desc（最新在前）；asc 供导出/排障使用。 */
    order?: 'asc' | 'desc';
}
/** v1.17：审计查询统计与分面（facets 基于当前全部留存事件，便于构建稳定筛选项）。 */
export interface AuditQueryStats {
    stored: number;
    matched: number;
    dropped: number;
    retentionDays: number;
    maxEntries: number;
}
export interface AuditQueryFacets {
    kinds: Array<{
        value: string;
        count: number;
    }>;
    actors: Array<{
        value: string;
        count: number;
    }>;
    workspaces: Array<{
        value: string;
        count: number;
    }>;
    tools: Array<{
        value: string;
        count: number;
    }>;
    /** v1.17：原因码分面（GW-E-* 等）。 */
    reasonCodes: Array<{
        value: string;
        count: number;
    }>;
}
export interface AuditQueryResult {
    items: AuditEvent[];
    total: number;
    offset: number;
    limit: number;
    stats: AuditQueryStats;
    facets: AuditQueryFacets;
}
/** v1.17：GET /audit/export 结果（内容已在服务端做公式注入防护与脱敏）。 */
export interface AuditExportResult {
    format: 'csv' | 'json';
    filename: string;
    mime: string;
    content: string;
    total: number;
    exported: number;
    truncated: boolean;
}
/** 配置持久化能力/结果（v1.16：可选宿主 configEditor，缺失时仅运行时生效）。 */
export interface ConfigPersistenceInfo {
    supported: boolean;
}
export interface ConfigPersistenceResult {
    supported?: boolean;
    persisted: boolean;
    reason?: 'unavailable' | 'failed';
}
/** 配置信封（GET /config 的 data）。 */
export interface ConfigEnvelope {
    revision: number;
    config: Record<string, unknown>;
    /** v1.16：宿主官方配置持久化能力探测。 */
    persistence?: ConfigPersistenceInfo;
}
/** PUT /config 结果：失败携带错误码（GW-E-601 / GW-E-605）与可读错误路径。 */
export interface ConfigUpdateResult {
    ok: boolean;
    code?: string;
    errors?: string[];
    revision?: number;
    config?: Record<string, unknown>;
    /** v1.9：需重启才能完全生效的变更提示（如 WORKSPACE_STORE_DIR_RESTART_REQUIRED）。 */
    warnings?: string[];
    /** v1.16：面板保存是否经官方配置编辑器持久化到宿主 profile。 */
    persistence?: ConfigPersistenceResult;
}
/** C2：插件可见的网关服务（与 04 §3 一致）。 */
/** v1.27：错误聚合摘要（按 scope + code 聚合，summary 已脱敏，不含 agentId/路径）。 */
export interface DiagnosticsError {
    scope: string;
    code?: string;
    count: number;
    lastAt: number;
    summary: string;
}
/** v1.27：步骤摘要（GW-FR-011 / GW-T-301；不含消息原文与工具参数）。 */
export interface StepSummary {
    step: number;
    at: number;
    changed: boolean;
    visible: number;
    tokens: number;
    fingerprint: string;
    added: number;
    removed: number;
    blocked: number;
    candidates: number;
    workspace?: string;
}
/** v1.27：诊断快照（GET /api/tool-gateway/diagnostics 与 toolGateway.diagnostics() 返回）。 */
export interface DiagnosticsSnapshot {
    version: string;
    apiVersion: string;
    now: number;
    metrics: Record<string, number>;
    errors: DiagnosticsError[];
    steps: {
        stats: {
            recorded: number;
            changes: number;
            churnWarnings: number;
            buffered: number;
            max: number;
            threshold: number;
            windowChanges: number;
        };
        recent: StepSummary[];
    };
    logs: Array<{
        at: number;
        level: 'debug' | 'info' | 'warn' | 'error';
        event: string;
        fields?: Record<string, string | number | boolean>;
        suppressed?: number;
    }>;
    logStats: {
        emitted: number;
        suppressed: number;
        dropped: number;
        byLevel: Record<'debug' | 'info' | 'warn' | 'error', number>;
    };
    persistence?: {
        writes: number;
        writeFailures: number;
        coalesced: number;
        lastWriteMs: number;
        bytes: number;
    };
}
export interface ToolGatewayService {
    readonly apiVersion: string;
    /** v1.27：诊断快照（指标、错误摘要、步骤摘要、最近日志）；可选方法便于旧实现降级。 */
    diagnostics?(): DiagnosticsSnapshot;
    /** v1.27：登记一次运行时错误（指标 + 日志 + 最近错误摘要；可选方法）。 */
    recordError?(scope: string, err: unknown, code?: string): void;
    declare(manifest: ToolManifest): () => void;
    reportAvailability(report: ToolAvailability): () => void;
    reportAvailabilityBatch(reports: ToolAvailability[]): () => void;
    unlock(agentId: string | undefined, toolName: string): ManualResult;
    deny(agentId: string | undefined, toolName: string): ManualResult;
    undeny(agentId: string | undefined, toolName: string): ManualResult;
    status(agentId?: string): GatewayStatus;
    explain(agentId: string, toolName: string): ToolExplain | null;
    evaluate(agentId: string): ManualResult;
    /** v1.10：等待工作空间存储完成加载（冷启动面板/桥路由预热，幂等）。 */
    ready?(): Promise<void>;
    listWorkspaces(): WorkspaceSummary[];
    getWorkspace(index: string): WorkspaceDetail | null;
    putWorkspace(index: string, patch: WorkspacePatch, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    deleteWorkspace(index: string, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    resolveWorkspace(agentId: string): WorkspaceResolved | null;
    actWorkspaceSuggestion(index: string, toolName: string, action: 'accept' | 'dismiss', opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    /** 保存前预览（纯计算，不落盘；可选方法，缺失时 HTTP 桥返回 503 GW-E-604）。 */
    previewWorkspace?(index: string, patch: WorkspacePatch): {
        ok: boolean;
        message?: string;
        preview?: WorkspacePreview;
    };
    agentIdOfSessionIndex?(index: string): string | null;
    poolEntries?(agentId?: string): PoolEntry[];
    /** v1.19：工具池插件目录（宿主动态插件元数据 + 工具计数；缺失时 HTTP 桥返回 503）。 */
    poolPlugins?(agentId?: string): PoolPluginsEnvelope;
    auditEvents?(limit?: number, kind?: string): AuditEvent[];
    getConfig?(): ConfigEnvelope;
    updateConfig?(patch: unknown, opts: {
        ifMatch: number;
    }): ConfigUpdateResult;
}
export declare const API_VERSION = "1.31.0";
export declare const CONTRACTS_SCHEMA_VERSION: 1;
