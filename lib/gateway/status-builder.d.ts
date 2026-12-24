/**
 * v1.30：网关状态投影纯函数域（从 gateway/core.ts 的 status() 拆分）。
 * 输入工具池快照、会话存储快照、工作空间状态、持久化/降级观测与宿主能力，输出 GatewayStatus；
 * 不读写存储、不触发策略重算、不发射指标/审计。
 */
import type { DiagnosticsError, GatewayStatus, HostWorkspaceSyncInfo } from '../contracts.js';
import type { Config } from '../config.js';
import type { HostCapabilities } from '../host/adapter.js';
import type { Decision, PoolSnapshot } from '../model/types.js';
import type { SessionEntry } from '../session/session.js';
import type { WorkspaceView } from '../workspace/types.js';
import type { WorkspaceStoreState } from '../workspace/types.js';
/** 面板/状态提示候选上限（与决策 hint 上限一致）。 */
export declare const STATUS_HINT_CAP = 16;
export interface PersistenceStatusInput {
    configured: boolean;
    enabled: boolean;
    loaded: boolean;
    degraded: 'none' | 'backup' | 'reset';
    cacheEnabled: boolean;
    auditEnabled: boolean;
    snapshots: number;
    stats?: {
        writes: number;
        writeFailures: number;
        coalesced: number;
        lastWriteMs: number;
        bytes: number;
    };
}
export interface GatewayStatusInput {
    version: string;
    apiVersion: string;
    cfg: Config;
    pool: PoolSnapshot;
    entries: SessionEntry[];
    wsState: WorkspaceStoreState;
    hostWs: HostWorkspaceSyncInfo;
    adapterDegradedActive: boolean;
    degradedReason: string | undefined;
    effectiveMode: 'scope-restrict' | 'observe-only';
    nextProbeAt: number;
    nowMs: number;
    configRevision: number;
    capabilities: HostCapabilities;
    persistence: PersistenceStatusInput;
    errors: DiagnosticsError[];
    sessionEntry: SessionEntry | undefined;
    sessionView: WorkspaceView | undefined;
    lastDecision: Decision | undefined;
    /** 当 sessionEntry 存在时，该会话当前可见工具名集合。 */
    visibleSet: ReadonlySet<string>;
    /** 当 sessionEntry 存在时，该会话预设 universe（null 表示不做预设过滤）。 */
    universe: ReadonlySet<string> | null;
    /** 当 sessionEntry 存在时，该会话预设官方工具集（PTC 直通时为空）。 */
    presetToolset: string[];
    presetToolsetBaseActive: boolean;
}
/** v1.30：构建 GatewayStatus（语义与 v1.29 完全一致）。 */
export declare function buildGatewayStatus(input: GatewayStatusInput): GatewayStatus;
