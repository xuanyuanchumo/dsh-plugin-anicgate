/** v1.42：宿主工作目录事实读取（从 core-policy 拆分的纯读取域，隔离宿主异常与多会话串扰）。 */
import type { AgentLike } from './core-helpers.js';
export interface WorkspaceFactRead {
    raw: string | null;
    source: 'workingDirectory' | 'sessionHeader' | 'none';
    hostId?: string;
}
export declare function readWorkspaceFactFromHost(agent: AgentLike, onReadError?: () => void): WorkspaceFactRead;
