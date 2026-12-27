import type { AuditEvent, HostWorkspaceMeta, HostWorkspaceSyncInfo, WorkspaceProfile, WorkspaceResolved, WorkspaceSource } from '../contracts.js';
import type { Config } from '../config.js';
import type { HostWorkspaceSource } from '../host/workspace-source.js';
import type { PoolSnapshot } from '../model/types.js';
import type { WorkspaceIndexEntry, WorkspaceKey, WorkspaceStoreState, WorkspaceView } from './types.js';
import { WorkspaceUsageTracker } from './usage.js';
import type { SessionMemberLocation, WorkspaceSessionsSnapshot } from './types.js';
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
interface ObservedEntry {
    keyObj: WorkspaceKey;
    sessions: Set<string>;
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
export declare abstract class WorkspaceManagerBase {
    protected readonly opts: WorkspaceManagerOptions;
    protected abstract releaseSessionAt(key: string, sessionId: string): boolean;
    protected abstract observe(keyObj: WorkspaceKey, sessionId?: string): void;
    protected abstract entryByKey(key: string): WorkspaceIndexEntry | null;
    protected abstract entryByIndex(index: string): WorkspaceIndexEntry | null;
    protected store: WorkspaceStoreState;
    protected observed: Map<string, ObservedEntry>;
    readonly usage: WorkspaceUsageTracker;
    protected initPromise: Promise<void> | null;
    /** v1.10：首次解析后冻结存储目录，热改 storeDir 需重启才切换，避免内存态与磁盘目录分裂。 */
    protected resolvedDataDir: string | null;
    /** v1.9：串行化所有写事务（PUT/DELETE/建议处理/自动拉取），避免并发 If-Match 双通过导致丢失更新。 */
    protected mutationChain: Promise<unknown>;
    /** v1.17：宿主工作区按规范键投影 + 上次同步签名（避免高频轮询重建索引）。 */
    protected hostByKey: Map<string, HostWorkspaceMeta>;
    protected hostSig: string;
    constructor(opts: WorkspaceManagerOptions);
    protected runExclusive<T>(task: () => Promise<T>): Promise<T>;
    dataDir(): string;
    /**
     * 幂等初始化（v1.8：缓存进行中的 Promise，消除并发 init/写入竞态；失败时清空以便重试）。
     */
    init(): Promise<void>;
    /** 测试用：同步注入状态（跳过磁盘）。 */
    resetForTest(profiles?: WorkspaceProfile[], degraded?: WorkspaceStoreState['degraded']): void;
    storeState(): WorkspaceStoreState;
    protected profileByKey(key: string): WorkspaceProfile | null;
    protected rebuildIndex(hostAlreadySynced?: boolean): void;
    /** 构建宿主工作区投影（不触发索引重建）。 */
    protected computeHostFacts(): {
        sig: string;
        byKey: Map<string, HostWorkspaceMeta>;
    };
    protected refreshHostCache(): void;
    /** v1.17：宿主工作区变化时按需重建索引；无变化时保持 revision 稳定。 */
    protected syncHostFacts(): void;
    /** v1.17：宿主工作区同步能力与数量（/workspaces 与 /status 共用）。 */
    hostStatus(): HostWorkspaceSyncInfo;
    protected tailOf(canonical: string): string;
    /** 由宿主目录事实解析（12 A11 纯路径部分）；未启用或事实不可用 → inherit。 */
    resolveFact(raw: string | null, source: WorkspaceSource, opts?: ResolveOptions): ResolvedWorkspace;
    /**
     * v1.38：某工作空间的会话成员（宿主有序成员优先，其次仅网关观测会话；按 sessionRef 去重）。
     * 不返回原始 sessionId/路径；未找到工作空间索引时返回 null。
     */
    workspaceSessionMembers(index: string): WorkspaceSessionsSnapshot | null;
    /** v1.38：跨工作空间按 sessionRef 定位会话（宿主成员优先，其次网关观测记录）。 */
    locateSessionMember(ref: string): SessionMemberLocation | null;
    protected inherit(source: WorkspaceSource, cfg: Config, pool: PoolSnapshot): ResolvedWorkspace;
}
export {};
