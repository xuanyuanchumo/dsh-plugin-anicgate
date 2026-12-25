/** v1.36：工作空间管理器视图/变更层（从 workspace/manager.ts 拆分）：会话观察、列表/详情投影与提交/删除。 */
import type { WorkspaceDetail, WorkspacePreview, WorkspaceProfile, WorkspaceResult, WorkspaceSummary } from '../contracts.js';
import type { WorkspaceIndexEntry, WorkspaceKey, WorkspaceView } from './types.js';
import { WorkspaceManagerBase } from './manager-base.js';
export declare abstract class WorkspaceManagerView extends WorkspaceManagerBase {
    observe(keyObj: WorkspaceKey, sessionId?: string): void;
    /**
     * v1.11：仅解绑指定工作空间观察项（用于目录切换），保留该会话在其他键上的观察关系。
     * v1.12：空观察项一律移除（已配置键由 profile 保证索引，不保留会制造“幽灵工作空间”）；
     * 仅在移除的是未配置键（索引条目随之消失）时重建索引。
     */
    releaseSessionAt(key: string, sessionId: string): boolean;
    releaseSession(sessionId: string): string[];
    protected entryByKey(key: string): WorkspaceIndexEntry | null;
    protected entryByIndex(index: string): WorkspaceIndexEntry | null;
    protected sessionCountOf(key: string): number;
    protected viewFor(entry: WorkspaceIndexEntry, prof: WorkspaceProfile | null): WorkspaceView;
    listWorkspaces(): WorkspaceSummary[];
    getWorkspace(index: string): WorkspaceDetail | null;
    /** 保存前预览（12 A17，纯函数无 IO）。 */
    previewWorkspace(index: string, patchInput: unknown): {
        ok: boolean;
        message?: string;
        preview?: WorkspacePreview;
    };
    protected commitProfiles(nextProfiles: WorkspaceProfile[], now: number): Promise<{
        ok: true;
    } | {
        ok: false;
        code: string;
    }>;
    putWorkspace(index: string, patchInput: unknown, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
    deleteWorkspace(index: string, opts: {
        ifMatch: number;
    }): Promise<WorkspaceResult>;
}
