/** v1.36：宿主上下文类型、Agent 载荷提取与宿主事件桥接（从 index.ts 拆分）。 */
import { type GatewayCore, type AgentLike } from './gateway/core.js';
import type { ToolsScopeFace } from './host/adapter.js';
export interface GatewayHostContext {
    tools?: ToolsScopeFace;
    on?: (event: string, listener: (...args: never[]) => unknown) => (() => void) | void;
    get?: (name: string, strict?: boolean) => unknown;
    inject?: (deps: string[], callback: (...args: never[]) => unknown) => unknown;
    effect?: (fn: () => (() => void | Promise<void>) | void, label?: string) => unknown;
    provide?: (name: string, value: unknown) => (() => void) | void;
    webServer?: unknown;
    workspaceRegistry?: unknown;
    agentPresets?: unknown;
    logger?: {
        debug?: (msg: string) => void;
        info?: (msg: string) => void;
        warn?: (msg: string) => void;
        error?: (msg: string) => void;
    };
    [key: string]: unknown;
}
export declare function extractAgent(payload: unknown): AgentLike | null;
export interface HostEventBridgeDeps {
    host: GatewayHostContext;
    core: GatewayCore;
    rememberAgent: (agent: AgentLike) => boolean;
    scheduleCollect: (delay?: number) => void;
    collectTools: () => Promise<void>;
    debounceRef: {
        current: ReturnType<typeof setTimeout> | null;
    };
    liveAgents: Map<string, AgentLike>;
}
/** 注册宿主事件监听（tools/change、插件变更、预设/Agent 生命周期、session/event、pre-step 瀑布）。 */
export declare function registerHostEvents(deps: HostEventBridgeDeps, disposers: Array<() => void>): void;
