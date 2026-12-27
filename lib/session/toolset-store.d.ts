export declare const SESSION_TOOLSET_FILE = "session-toolsets.json";
export declare const SESSION_TOOLSET_BACKUP = "session-toolsets.json.bak";
export interface StoredSessionToolset {
    mode: 'inherit' | 'custom';
    added: string[];
    removed: string[];
    revision: number;
    updatedAt: number;
}
export interface SessionToolsetPatchInput {
    mode: 'inherit' | 'custom';
    added?: readonly string[];
    removed?: readonly string[];
}
export type SessionToolsetPutResult = {
    ok: true;
    entry: StoredSessionToolset;
} | {
    ok: false;
    code: 'GW-E-613' | 'GW-E-614' | 'GW-E-615';
};
export interface SessionToolsetStoreState {
    entries: number;
    degraded: 'none' | 'backup' | 'reset';
}
/** 校验并规范化 PUT 负载（纯函数，供路由与存储共用）。 */
export declare function normalizeSessionToolsetPatch(raw: unknown): SessionToolsetPatchInput | null;
export declare function parseSessionToolsetsFile(text: string): {
    ok: true;
    entries: Array<StoredSessionToolset & {
        ref: string;
    }>;
    updatedAt: number;
} | {
    ok: false;
};
export declare class SessionToolsetStore {
    private entries;
    private dir;
    private loaded;
    private loadedState;
    private chain;
    private enqueue;
    state(): SessionToolsetStoreState;
    /** 加载持久化文件；未加载/失败时按空表处理（继承默认），会尝试 .bak 回退。 */
    load(dir: string): Promise<void>;
    private applyLoaded;
    /** 读取某会话覆盖视图；不存在或未加载返回继承默认 revision 0。 */
    view(ref: string): StoredSessionToolset;
    private persist;
    /** 写入覆盖：If-Match revision 必须等于当前 revision（不存在视为 0）；成功递增 revision。 */
    put(ref: string, patch: SessionToolsetPatchInput, ifMatch: number, now: number): Promise<SessionToolsetPutResult>;
}
