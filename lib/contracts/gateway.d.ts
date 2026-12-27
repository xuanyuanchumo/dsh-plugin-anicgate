import type { UnmanagedPolicy } from './core.js';
export type BlockCode = 'NOT_REGISTERED' | 'NOT_ACTIVE' | 'UNAVAILABLE' | 'USER_DENIED' | 'SUSPENDED' | 'UNMANAGED' | 'WORKSPACE_DENIED' | 'WORKSPACE_SCOPE_BLOCKED' | 'PRESET_SCOPE_BLOCKED' | 'MANUAL_ONLY' | 'STEP_CAP' | 'COOLDOWN' | 'BLOCKED_BY_MAX_ACTIVE' | 'BLOCKED_BY_TOKEN_BUDGET' | 'AUTO_UNLOCK_DISABLED' | 'FILTER_DISABLED';
import type { DiagnosticsError } from './diagnostics.js';
import type { WorkspaceMode, WorkspaceSource } from './workspace.js';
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
export type ReasonType = 'session_init' | 'base_union' | 'base_restore' | 'auto_unlock' | 'feedback_unlock' | 'manual_unlock' | 'manual_deny' | 'manual_undeny' | 'suspended_unavailable' | 'tool_unregistered' | 'mode_switched' | 'restore' | 'session_evicted' | 'workspace_seed' | 'workspace_reconcile' | 'workspace_switch' | 'unmanaged_reconcile' | 'preset_reconcile' | 'session_override';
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
        /** v1.38：稳定不透明会话引用（sr_<16hex>）；不暴露宿主原始 sessionId。 */
        sessionRef?: string;
        startedAt: number;
        steps: number;
        activeCount: number;
        workspaceIndex?: string;
        /** v1.25：本次运行是否由磁盘会话快照冷恢复。 */
        restored?: boolean;
    }>;
    session: null | {
        index: string;
        /** v1.38：稳定不透明会话引用（sr_<16hex>）。 */
        sessionRef?: string;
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
