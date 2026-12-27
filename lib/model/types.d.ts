import type { AvailabilityReason, BlockCode, Blocked, Reason, ToolManifest } from '../contracts.js';
import type { WorkspaceView } from '../workspace/types.js';
export type ToolSource = 'tool' | 'mcp' | 'unknown';
export type ManifestStatus = 'managed' | 'unmanaged' | 'pending' | 'invalid';
export interface ToolRecord {
    readonly name: string;
    readonly source: ToolSource;
    readonly description: string;
    readonly parameters: unknown;
    /** 宿主 ToolDefinition.guidance 解析出的提示文本（不存在或不可读时为 null）。 */
    guidance: string | null;
    /** 宿主 ToolDefinition.deferLoading === true（仅观测，不改变策略）。 */
    deferLoading: boolean;
    readonly pluginId: string | null;
    /** v1.24：插件是否为宿主官方来源（由 plugin-catalog origin/official 动态注入，不维护静态名单）。 */
    official?: boolean;
    registered: boolean;
    manifest: Readonly<ToolManifest> | null;
    manifestStatus: ManifestStatus;
    availability: {
        available: boolean;
        reasonCode?: AvailabilityReason;
        revision: number;
    } | null;
    readonly registrationOrder: number;
    readonly keywords: readonly string[];
    defDigest: string;
    readonly tags: readonly string[];
    tokens: number | null;
    readonly firstSeenAt: number;
    lastSeenAt: number;
}
export interface PoolSnapshot {
    readonly version: number;
    readonly builtAt: number;
    readonly signature: string;
    readonly byName: ReadonlyMap<string, ToolRecord>;
    /** 稳定序：registrationOrder 升序，再按 name 字典序。 */
    readonly names: readonly string[];
    readonly baseOrder: readonly string[];
    /** 池中全部工具（names 序）。 */
    readonly all: readonly ToolRecord[];
    readonly available: readonly ToolRecord[];
    readonly availableNames: ReadonlySet<string>;
    readonly totalTokens: number;
    readonly managedCount: number;
    readonly unmanagedCount: number;
    readonly pendingCount: number;
    /** v1.25：历史字段保留；不再截断工具，恒为 0。 */
    overflow: number;
    /** v1.25：历史字段保留；恒为空数组（无硬容量溢出）。 */
    overflowNames: readonly string[];
    /** v1.25：有效池容量；null 表示不设上限（默认 maxPoolTools=0）；正数为动态扩容后的软容量。 */
    capacity?: number | null;
    /** v1.25：当前工具数超过配置软容量后是否已自动扩容。 */
    capacityExpanded?: boolean;
    /** v1.25：池元数据缓存统计（LRU+TTL）。 */
    cache?: {
        hits: number;
        misses: number;
        expired: number;
        evictions: number;
        size: number;
        capacity: number;
    };
    /** v1.20：网关自身注册的内部工具名（gateway_tools / gateway_status；始终优先常驻）。 */
    readonly internalNames: readonly string[];
    /** v1.20：宿主定义中声明 deferLoading === true 的工具数（观测值）。 */
    readonly deferLoadingCount: number;
}
export interface SessionState {
    readonly agentId: string;
    readonly startedAt: number;
    baseSet: string[];
    activeSet: Set<string>;
    suspended: Set<string>;
    denied: Set<string>;
    feedbackQueue: string[];
    appliedNames: string[] | null;
    appliedFingerprint: string | null;
    cooldownRemaining: number;
    cacheHitStreak: number;
    fingerprintChanges: number;
    steps: number;
    lastStepKey: string | null;
    needBaseResolve: boolean;
    basePoolVersion: number;
    overBudget: boolean;
    adapterMode: string | null;
    lastChange: {
        step: number;
        reasons: Reason[];
        blocked: Blocked[];
        at: number;
    } | null;
    workspaceKey: string | null;
    workspaceRevision: number;
    pinnedSnapshot: string[];
    workspaceOverBudget: boolean;
    /** v1.22：调用频率晋升的动态常驻工具（与 baseSet 合并，受 denied/workspace/scope/universe 约束）。 */
    promotedTools: Set<string>;
    /** v1.24：显式 deactivate 的工具，本会话不再自动回填（显式 activate 可清除）。 */
    deactivated?: Set<string>;
    /** v1.24：来源观测集合（用于状态面板区分 base/manual/feedback 激活来源）。 */
    manualActivated?: Set<string>;
    feedbackActivated?: Set<string>;
    /** v1.22：最近一步按动态预算（含 PTC 放宽）计算出的有效预算，用于状态投影与 gateway_tools 准入。 */
    effectiveToolBudget: number;
    effectiveTokenBudget: number;
}
export interface SessionStatePatch {
    baseSet?: string[];
    activeSet?: Set<string>;
    suspended?: Set<string>;
    denied?: Set<string>;
    feedbackQueue?: string[];
    cooldownRemaining?: number;
    cacheHitStreak?: number;
    fingerprintChanges?: number;
    steps?: number;
    lastStepKey?: string | null;
    needBaseResolve?: boolean;
    basePoolVersion?: number;
    overBudget?: boolean;
    appliedNames?: string[];
    appliedFingerprint?: string;
    lastChange?: SessionState['lastChange'];
    workspaceKey?: string | null;
    workspaceRevision?: number;
    pinnedSnapshot?: string[];
    workspaceOverBudget?: boolean;
    promotedTools?: Set<string>;
    deactivated?: Set<string>;
    manualActivated?: Set<string>;
    feedbackActivated?: Set<string>;
    effectiveToolBudget?: number;
    effectiveTokenBudget?: number;
}
export interface SignalHit {
    kind: 'feedback' | 'explicit' | 'userName' | 'nameToken' | 'tag' | 'keyword';
    weight: number;
    ref: string;
}
export interface Candidate {
    name: string;
    score: number;
    triggerRank: number;
    signals: SignalHit[];
    eligible: boolean;
    blockedReason?: BlockCode;
}
export interface StepContext {
    stepKey: string | null;
    /** 用户消息文本（已提取，不含参数值）。 */
    messages: string[];
    /** 工作区事实（cwd 路径段 / 文件名）——仅参与标签命中。 */
    workspaceFacts: string[];
    now: number;
    ptc: boolean;
    /** v1.3：当前会话绑定的工作空间视图（inherit 也可能是非 null 视图）。 */
    workspaceView?: WorkspaceView | null;
    /** v1.8：本步由非首步目录切换触发（P-08：丢弃旧空间解锁集，仅保留新 seed）。 */
    workspaceSwitched?: boolean;
    /** v1.22：会话 Preset 真实可见工具集合（null/undefined 表示不做预设过滤）。 */
    presetUniverse?: ReadonlySet<string> | null;
    /** v1.39：会话级最小工具集覆盖 delta（inherit/空 delta 与 v1.38 行为一致）。 */
    sessionToolset?: {
        mode: 'inherit' | 'custom';
        added: readonly string[];
        removed: readonly string[];
    } | null;
    /** v1.29：会话 Agent Preset 包含的官方工具集（open 准入下作为最小常驻集，其余工具保持动态方案）。 */
    presetTools?: readonly string[] | null;
}
export interface Decision {
    nextState: SessionStatePatch;
    changed: boolean;
    nextFingerprint: string;
    diff: {
        added: string[];
        removed: string[];
    };
    reasons: Reason[];
    blocked: Blocked[];
    candidateCount: number;
    candidates: Candidate[];
    tokenEstimate: number;
    manualOnly: string[];
    warnings: string[];
}
export interface HiddenCallInfo {
    agentId?: string;
    toolName: string;
}
export type { BlockCode };
