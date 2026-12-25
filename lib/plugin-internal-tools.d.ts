/** v1.36：内嵌工具（gateway_status / gateway_tools）注册与热切换（从 index.ts 拆分）。 */
import { type GatewayCore } from './gateway/core.js';
import type { ToolsScopeFace } from './host/adapter.js';
export declare const INTERNAL_TOOL_NAMES: {
    readonly status: 'gateway_status';
    readonly discovery: 'gateway_tools';
};
export interface InternalToolsDeps {
    core: GatewayCore;
    tools?: ToolsScopeFace;
    scheduleCollect: (delay?: number) => void;
}
export declare function createInternalToolsSync({ core, tools, scheduleCollect }: InternalToolsDeps): {
    syncInternalTools: () => boolean;
    dispose: () => void;
};
