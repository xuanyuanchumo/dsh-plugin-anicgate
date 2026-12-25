import { type SessionEntry } from '../session/session.js';
import { type AgentLike } from './core-helpers.js';
import { GatewayCorePreStep } from './core-pre-step.js';
export declare abstract class GatewayCoreAgent extends GatewayCorePreStep {
    /** 由 index.ts 在 agent/created 时调用（可选：提前挂 hook 并在首次模型请求前预置基础可见集）。 */
    onAgentCreated(agent: AgentLike): void;
    /** 记录施加 restrict 后仍可见的隐藏集合成员（host own/include 注册不受 restrict 约束）。 */
    protected refreshHostExemptNames(entry: SessionEntry, agent: AgentLike, visible: ReadonlySet<string>, _allNames: readonly string[]): void;
    /**
     * v1.21：在 agent/created 时预置首次模型请求的 restrict 可见集。
     * 宿主 Driver 在 agent/pre-step 之前就完成 ToolStep 捕获，因此只在 pre-step 施加 restrict
     * 会让每个新会话的第一次请求仍暴露全部工具（单轮问答零收益）。此处按当前池的 base ∪ 内部入口
     * 与工作空间视图预置首步约束并同步 activeSet/baseSet；首次 pre-step 仍以 steps===0 权威重算。
     * 任何失败只计数，不影响 agent 创建（由 pre-step 正常重试）。
     */
    protected primeSessionRestriction(entry: SessionEntry, agent: AgentLike): void;
    onAgentDisposed(agent: AgentLike): Promise<void>;
    protected runAgentDisposed(agent: AgentLike): Promise<void>;
    /**
     * 配置热更新：保留现有视图快照（避免重启前权限空窗）、标记 base 重算、重挂 hook，
     * 并对 enabled=false / observe-only 立即恢复宿主约束。
     * v1.13：不再因任意 workspace 配置变化解冻快照或清空超预算标记；
     * next-session 语义由 frozenView 合并实现，预算状态在下一步按有效视图重算。
     */
    onConfigApplied(_workspaceChanged?: boolean, modeChanged?: boolean): void;
    protected disposeAdapter(rt: SessionEntry['runtime']): void;
    /** 降级/关闭/observe-only 时释放全部会话的宿主 restrict，避免残留约束。 */
    protected restoreAllRestrictions(): void;
    protected scheduleDegradedProbe(): void;
    /** 进入适配降级：切换 observe-only、释放既有约束、安排半开探测（60 s 起，倍增至 10 min）。 */
    protected enterDegraded(reason: string, detail: string, code?: string): void;
    protected cleanupEntry(entry: SessionEntry, reason: 'disposed' | 'evicted'): void;
    protected attachAgent(entry: SessionEntry, agent: AgentLike): void;
}
