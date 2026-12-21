import type { AuditEvent, AutoPullMode, HostWorkspaceSyncInfo, WorkspaceDetail, WorkspacePreview, WorkspaceProfile, WorkspaceResolved, WorkspaceResult, WorkspaceSource, WorkspaceSummary } from '../contracts.js';
import type { Config } from '../config.js';
import type { HostWorkspaceSource } from '../host/workspace-source.js';
import type { PoolSnapshot } from '../model/types.js';
import { cmpStr } from '../util/text.js';
import type { WorkspaceIndexEntry, WorkspaceKey, WorkspaceStoreState, WorkspaceView } from './types.js';
import { WorkspaceUsageTracker } from './usage.js';
export interface WorkspaceManagerOptions {
    getConfig: () => Config;
    getPool: () => PoolSnapshot;
    now: () => number;
    audit: (event: Omit<AuditEvent, 'ts'>) => void;
    onCommitted?: (event: {
        key: string;
        index: string | null;
        profile: WorkspaceProfile | null;
        prev: WorkspaceProfile | null;
        tighten: boolean;
    }) => void;
    env?: NodeJS.ProcessEnv;
    homeDir?: string;
    /** v1.17：DSH 宿主工作区只读来源（缺失时保持 v1.16 行为）。 */
    hostWorkspaces?: HostWorkspaceSource;
}
export interface ResolvedWorkspace {
    key: WorkspaceKey | null;
    keyString: string | null;
    index: string | null;
    entry: WorkspaceIndexEntry | null;
    profile: WorkspaceProfile | null;
    view: WorkspaceView;
    resolved: WorkspaceResolved | null;
    source: WorkspaceSource;
    degraded: boolean;
}
export interface ResolveOptions {
    hostId?: string;
    sessionId?: string;
    /** v1.11：该会话上一步绑定的工作空间 key；目录切换/失效时先解绑旧观察项，避免会话计数泄漏与索引陈旧。 */
    previousKey?: string | null;
    source?: Exclude<WorkspaceSource, 'none'>;
}
/**
 * 工作空间策略管理器：解析/合成/索引/持久化/自动拉取 的统一入口（12 A11/A13/A15/A16/A17）。
 * 纯计算部分在 path/view/usage；本类只做编排与先落盘后提交。
 */
export declare class WorkspaceManager {
    private readonly opts;
    private store;
    private observed;
    readonly usage: WorkspaceUsageTracker;
    private initPromise;
    /** v1.10：首次解析后冻结存储目录，热改 storeDir 需重启才切换，避免内存态与磁盘目录分裂。 */
    private resolvedDataDir;
    /** v1.9：串行化所有写事务（PUT/DELETE/建议处理/自动拉取），避免并发 If-Match 双通过导致丢失更新。 */
    private mutationChain;
    /** v1.17：宿主工作区按规范键投影 + 上次同步签名（避免高频轮询重建索引）。 */
    private hostByKey;
    private hostSig;
    constructor(opts: WorkspaceManagerOptions);
    private runExclusive;
    dataDir(): string;
    /**
     * 幂等初始化（v1.8：缓存进行中的 Promise，消除并发 init/写入竞态；失败时清空以便重试）。
     */
    init(): Promise<void>;
    /** 测试用：同步注入状态（跳过磁盘）。 */
    resetForTest(profiles?: WorkspaceProfile[], degraded?: WorkspaceStoreState['degraded']): void;
    storeState(): WorkspaceStoreState;
    private profileByKey;
    private rebuildIndex;
    /** 构建宿主工作区投影（不触发索引重建）。 */
    private computeHostFacts;
    private refreshHostCache;
    /** v1.17：宿主工作区变化时按需重建索引；无变化时保持 revision 稳定。 */
    private syncHostFacts;
    /** v1.17：宿主工作区同步能力与数量（/workspaces 与 /status 共用）。 */
    hostStatus(): HostWorkspaceSyncInfo;
    private tailOf;
    /** 由宿主目录事实解析（12 A11 纯路径部分）；未启用或事实不可用 → inherit。 */
    resolveFact(raw: string | null, source: WorkspaceSource, opts?: ResolveOptions): ResolvedWorkspace;
    private inherit;
    observe(keyObj: WorkspaceKey, sessionId?: string): void;
    /**
     * v1.11：仅解绑指定工作空间观察项（用于目录切换），保留该会话在其他键上的观察关系。
     * v1.12：空观察项一律移除（已配置键由 profile 保证索引，不保留会制造“幽灵工作空间”）；
     * 仅在移除的是未配置键（索引条目随之消失）时重建索引。
     */
    releaseSessionAt(key: string, sessionId: string): boolean;
    releaseSession(sessionId: string): string[];
    private entryByKey;
    private entryByIndex;
    private sessionCountOf;
    private viewFor;
    listWorkspaces(): WorkspaceSummary[];
    getWorkspace(index: string): WorkspaceDetail | null;
    /** 保存前预览（12 A17，纯函数无 IO）。 */
    previewWorkspace(index: string, patchInput: unknown): {
        ok: boolean;
        message?: string;
        preview?: WorkspacePreview;
    };
    private commitProfiles;
    putWorkspace(index: string, patchInput: unknown, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    deleteWorkspace(index: string, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    actWorkspaceSuggestion(index: string, toolName: string, action: 'accept' | 'dismiss', opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    /**
     * 会话结束后的自动拉取评估（A15）：v1.9 先执行闲置自动常驻降级（idleDemoteDays，仅 source='auto'），
     * 再按模式写入 suggestions 或 auto 提升一个（受 maxPerWeek 与 maxPinnedTools 限制）。
     */
    evaluateAutoPull(keyString: string, _sessionId?: string): Promise<{
        suggestions: number;
        promoted: string | null;
        demoted: string[];
        refreshed?: number;
        pruned?: number;
    }>;
    /** 当前状态下某工具的自动拉取资格（面板/explain 用）。 */
    autoPullModeOf(prof: WorkspaceProfile | null, cfg: Config): AutoPullMode;
}
export { cmpStr };
