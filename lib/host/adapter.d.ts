import type { AdapterMode, BlockCode } from '../contracts.js';
/** 宿主事件订阅面（Cordis `ctx.on` 或旧版 `tools.on` 的结构化最小类型）。 */
export type EventSubscribe = (event: string, listener: (...args: never[]) => unknown) => (() => void) | void;
/** 宿主 ToolErrorInfo 的结构化最小面（dsh-tools 0.3+：`name` 与 `code` 均为必填）。 */
export interface HostErrorInfo {
    name: string;
    code: string;
    reason?: string;
}
/** 宿主 ToolGuard 的结构化拒绝（dsh-tools 0.3+ 支持 `{ reason, info }`）。 */
export interface HostGuardDenial {
    reason: string;
    info?: HostErrorInfo;
}
/** 宿主 tools 服务的结构化最小面（按能力探测，不硬依赖具体版本类型）。 */
export interface ToolsScopeFace {
    restrict?: (filter: {
        allow?: readonly string[];
        deny?: readonly string[];
    }) => () => void;
    guard?: (guard: (execution: {
        name?: string;
        agent?: unknown;
    }) => string | HostGuardDenial | undefined) => () => void;
    on?: EventSubscribe;
    getAll?: (scope?: unknown) => readonly unknown[];
    /** 0.2 宿主的旧可见性读取接口（0.3.0-rc.2 起移除，仅能力探测用）。 */
    schemas?: (scope?: unknown) => readonly unknown[];
    register?: (tool: unknown) => (() => void) | void;
}
export interface HostCapabilities {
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
    /** v1.17：agentPresets.list + acquireScope 可用（用于枚举预设作用域工具）。 */
    agentPresets?: boolean;
    /** v1.17：workspaceRegistry.list 可用（用于读取同步宿主工作区）。 */
    workspaceRegistry?: boolean;
}
export interface PreToolVerdict {
    allow: boolean;
    reason?: string;
    code?: BlockCode;
}
export interface HookHandlers {
    /** 调用不可见工具（guard/pre-execute 兜底）→ 阻断并反馈；返回原因。 */
    onHiddenCall: (name: string, agent?: unknown) => PreToolVerdict;
    /** 放行分支：记录使用统计（仅 pre-execute）。 */
    onVisibleCall: (name: string, agent?: unknown) => void;
    /** v1.42：回调内部异常观测（绝不向宿主抛出）。 */
    onError?: (scope: 'guard' | 'pre-execute', err: unknown) => void;
}
export interface RestrictResult {
    ok: boolean;
    dispose: (() => void) | null;
    mode: AdapterMode;
    hiddenCount?: number;
    reason?: string;
}
/** v1.21：计算与 adapter 一致的 deny 列表（去重、排除不可 deny 的保留名），供幂等比较复用。 */
export declare function buildDenyList(visible: ReadonlySet<string>, allNames: readonly string[]): string[];
/** 网关隐藏调用拒绝的结构化错误名（ToolErrorInfo.name；code 为 BlockCode）。 */
export declare const HIDDEN_TOOL_ERROR_NAME = "GatewayHiddenToolError";
export declare function hiddenToolDenial(verdict: PreToolVerdict): HostGuardDenial;
/**
 * DSH 宿主适配层（能力探测 + 四层兜底）：
 * L1 `restrict({deny})` 可见性裁剪（继承工具；deny 对未提供名安全、不会像 allow 那样抛错）
 * L2 `guard` 单调拒绝（guard 不可绕过、无 allow 结果）
 * L3 `tools/pre-execute` 兜底拦截 + 反馈
 * L4 `observe-only` 仅计数
 */
export declare class HostAdapter {
    applyRestriction(scopeTools: ToolsScopeFace | undefined, visible: ReadonlySet<string>, allNames: readonly string[]): RestrictResult;
    /**
     * 安装 guard + pre-execute 兜底；返回幂等清理函数。
     * guard 仅做单调拒绝；pre-execute 负责放行计数与结构化拒绝（deny + info）。
     */
    installHooks(scopeTools: ToolsScopeFace | undefined, handlers: HookHandlers, opts: {
        guardEnabled: boolean;
        hostOn?: EventSubscribe;
        /** v1.42：核心已统一挂载全局 pre-execute 时关闭每会话重复订阅。 */
        listenPreExecute?: boolean;
        /** v1.42：回调异常时按配置 fail-closed 返回结构化拒绝（默认 fail-open 放行）。 */
        failClosedOnError?: boolean;
    }): Array<() => void>;
}
/** 宿主能力探测（非侵入；缺失的宿主服务一律降级为 false）。 */
export declare function detectCapabilities(ctx: {
    tools?: ToolsScopeFace;
    on?: unknown;
    get?: (name: string, strict?: boolean) => unknown;
}): HostCapabilities;
