import type { WorkspaceProfile } from '../contracts.js';
export declare const STORE_FILE = "workspaces.json";
export declare const BACKUP_FILE = "workspaces.json.bak";
export declare const LOCK_FILE = "workspaces.lock";
export declare const USAGE_FILE = "workspace-usage.json";
/** v1.25：存储文件安全护栏（覆盖 300+ 工具工作空间档案；仍拒绝符号链接/超大文件）。 */
export declare const MAX_STORE_BYTES: number;
/** 工作空间档案安全护栏（与 config.workspace.maxWorkspaces 最大 256 对齐）。 */
export declare const MAX_PROFILES = 256;
export type DegradedState = 'none' | 'backup' | 'reset';
export interface LoadResult {
    profiles: WorkspaceProfile[];
    degraded: DegradedState;
    /** 存储目录或主文件存在（用于区分全新安装与存储丢失）。 */
    existed: boolean;
}
/** 粗校验 + 安全边界校验持久化 profile（损坏/超限/非法名称回退；严格 patch 校验在 PUT 时完成）。 */
export declare function isValidProfile(v: unknown): v is WorkspaceProfile;
export declare function profileChecksum(payload: {
    schemaVersion: 1;
    updatedAt: number;
    profiles: readonly WorkspaceProfile[];
}): string;
export declare function defaultBaseDir(env?: NodeJS.ProcessEnv): string;
/** storeDir 解析：配置目录（相对路径视为相对 ~/.dsh）或 `<DSH_HOME>/tool-gateway`。 */
export declare function resolveStoreDir(configured: string, env?: NodeJS.ProcessEnv): string;
/** 加载工作空间存储：主文件 → .bak → 空（degraded 标记）；超 1 MiB / 非普通文件视为损坏候选。 */
export declare function loadWorkspaceStore(dir: string): Promise<LoadResult>;
export type PersistResult = {
    ok: true;
} | {
    ok: false;
    reason: string;
};
/**
 * 原子写：tmp 写入 + fsync + 现主文件备份为 .bak + rename。
 * 失败不改动现有主文件；返回错误供上层映射 GW-E-611（不提交内存）。
 */
export declare function persistWorkspaceStore(dir: string, profiles: readonly WorkspaceProfile[], updatedAt: number): Promise<PersistResult>;
