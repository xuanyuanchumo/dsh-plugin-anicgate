/**
 * v1.30：隐藏调用守卫判定纯函数域（从 gateway/core.ts 的 hiddenCallVerdict 拆分）。
 * 输入配置/工具池/会话状态/有效工作空间视图，输出放行或阻断码与反馈队列动作；
 * 指标、审计与队列写入等副作用由网关核心执行，保证判定逻辑可独立测试与复用。
 * 原因优先级严格遵循 03 §3.1：
 * NOT_REGISTERED → UNAVAILABLE → USER_DENIED → WORKSPACE_DENIED → WORKSPACE_SCOPE_BLOCKED →
 * PRESET_SCOPE_BLOCKED → SUSPENDED → UNMANAGED → MANUAL_ONLY → NOT_ACTIVE。
 */
import type { BlockCode } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot, SessionState } from '../model/types.js';
export interface HiddenVerdictInput {
    cfg: Config;
    effectiveMode: 'scope-restrict' | 'observe-only';
    pool: PoolSnapshot;
    state: SessionState;
    /** 会话 PTC 直通位（v1.23）。 */
    ptcBypass: boolean;
    /** 宿主作用域/自有工具（own/include，免受 deny 约束，v1.21/v1.24）。 */
    hostExemptNames: ReadonlySet<string>;
    toolName: string;
    /** 有效工作空间视图为 custom 模式。 */
    custom: boolean;
    viewDenied: ReadonlySet<string> | null;
    viewAllowed: ReadonlySet<string> | null;
    /** 工具是否在会话预设 universe 内（无预设过滤时恒为真）。 */
    inUniverse: boolean;
}
export interface HiddenVerdict {
    allow: boolean;
    /** 阻断码（allow=false 时存在）。 */
    code?: BlockCode;
    /** 阻断来自 PTC 直通分支（用户/工作空间显式禁止），原因文案不同。 */
    bypass?: boolean;
    /** NOT_ACTIVE 且满足自动解锁候选条件（纳管/可用/非挂起/非 manual/非禁止/非范围外）。 */
    enqueueable?: boolean;
    /** 本次应写入 feedbackQueue（尚未在队列且队列未满）。 */
    enqueue?: boolean;
    /** 调用前已在 feedbackQueue 中（用于原因文案）。 */
    alreadyQueued?: boolean;
}
/** v1.30：纯函数守卫判定；不修改 state / 不写审计与指标。 */
export declare function computeHiddenCallVerdict(input: HiddenVerdictInput): HiddenVerdict;
