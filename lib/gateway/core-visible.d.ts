/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：可见集/隐藏判定、调用频率与宿主校验。 */
import type { BlockCode } from '../contracts.js';
import type { PoolSnapshot, SessionState } from '../model/types.js';
import { type SessionEntry } from '../session/session.js';
import type { WorkspaceView } from '../workspace/types.js';
import { type AgentLike } from './core-helpers.js';
import { GatewayCoreAgent } from './core-agent.js';
export declare abstract class GatewayCoreVisible extends GatewayCoreAgent {
    /** v1.41：隐藏调用首次反馈后立即放行（由 GatewayCorePolicy 实现，确保同一步后续调用不再 NOT_ACTIVE）。 */
    protected abstract promoteFeedbackToolNow(entry: SessionEntry, toolName: string): boolean;
    /**
     * v1.42：插件级唯一全局 tools/pre-execute 回调。
     * 按 exec.agent 路由到真实会话，禁止把其他会话的判定/计数施加到当前调用；
     * 任何内部异常只计数并返回结构化 fail-open/fail-closed，绝不向宿主抛错。
     */
    protected handleHostPreExecute(exec: unknown, next: unknown): Promise<unknown>;
    protected hiddenCallVerdict(agentId: string, name: string): {
        allow: boolean;
        reason?: string;
        code?: BlockCode;
    };
    /** v1.41：统一记录工具需求（放行调用与隐藏反馈共用，按工作空间桶隔离统计）。 */
    protected recordToolDemand(agentId: string, name: string): void;
    protected visibleCall(agentId: string, name: string): void;
    /**
     * v1.22：会话级工具调用频率计数与动态晋升。
     * - 计数表容量 128，按插入序淘汰最旧键；单工具计数封顶 1e6；
     * - 达 promoteAfterCalls 时，把作用域内、已注册、非 manual-only、非基础集常驻的工具加入
     *   `promotedTools` 并置 `needBaseResolve=true`，下一步 resolveBase 将其并入基础集（若配额未满）；
     * - 晋升后仍受用户/工作空间禁止、可用性与工作空间 scope 约束；只影响本会话，不写回配置。
     */
    protected recordCallFrequency(entry: SessionEntry, name: string): void;
    protected visibleSetOf(state: SessionState, view: WorkspaceView | null, pool: PoolSnapshot): Set<string>;
    protected hostUniverseKey(agent?: AgentLike, exempt?: ReadonlySet<string>, extraSeen?: ReadonlySet<string>): string;
    protected denyKeyOf(visible: ReadonlySet<string>, allNames: readonly string[]): string;
    protected computeVisible(entry: SessionEntry, view: WorkspaceView | null): {
        visible: Set<string>;
        allNames: string[];
    };
    protected readHostVisibleNames(agent: AgentLike): string[] | null;
    /** E-03：校验上一步 restrict 效果；不匹配先重试一次，再次不匹配进入降级并等待半开探测。 */
    protected verifyAppliedSet(agent: AgentLike, entry: SessionEntry): void;
    protected degradeProbeFailed(entry: SessionEntry): void;
    /** 半开探测：退避到期后重试 restrict；成功恢复并让其他会话下一步重施约束。 */
    protected tryProbeDegraded(agent: AgentLike, entry: SessionEntry, view: WorkspaceView | null): boolean;
}
