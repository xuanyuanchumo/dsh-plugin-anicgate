import type { WorkspaceKey } from './types.js';
export interface CanonicalPath {
    readonly canonical: string;
    readonly pathTail: string;
    readonly kind: 'local' | 'host';
}
export interface CanonicalizeOptions {
    /** Windows/UNC 大小写折叠；默认按平台语义（win32 → true）。 */
    caseFold?: boolean;
    /** 展开 `~` 所需的 home 目录；未提供时 `~` 路径视为无事实。 */
    homeDir?: string;
}
/**
 * 规范化工作空间路径（纯函数，平台语义显式）：
 * - 分隔符归一，折叠连续分隔符，`.`/`..` 规范（根锚点不弹出）
 * - Windows 盘符 / UNC 大小写折叠（可配置），去尾斜杠（根除外）
 * - 相对路径、空串、含 NUL → null（视为无事实，不抛错）
 */
export declare function canonicalizeWorkspacePath(raw: string, opts?: CanonicalizeOptions): CanonicalPath | null;
/** 构造规范键（host 维度用于远程执行主机）。 */
export declare function makeWorkspaceKey(canonical: CanonicalPath, hostId?: string): WorkspaceKey;
/** 解析规范键字符串（仅内部：store profile.key / session 绑定）。 */
export declare function parseWorkspaceKey(key: string): {
    kind: 'local' | 'host';
    hostId?: string;
    canonical: string;
} | null;
/** 最近祖先目录的规范键（matchMode='nearest-ancestor' 用）。 */
export declare function parentCanonical(canonical: string): string | null;
