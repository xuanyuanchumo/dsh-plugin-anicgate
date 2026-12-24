/**
 * v1.32：工作空间 patch 校验/应用与 profile 体积/收紧判定纯函数域（从 workspace/view.ts 拆分）。
 * 负责 WorkspacePatch 白名单与边界校验、数组整体替换/保留 source·since 的纯应用、4 KB 上限与收紧判定；
 * 不读写 store、不访问宿主；视图组合/预览投影仍位于 view.ts。
 */
import type { AutoPullMode, WorkspacePatch, WorkspaceProfile, WorkspaceScope } from '../contracts.js';
import type { Config } from '../config.js';
export declare function cloneScope(scope: WorkspaceScope): WorkspaceScope;
export interface PatchValidation {
    ok: boolean;
    message?: string;
    patch?: WorkspacePatch;
}
/** 校验 WorkspacePatch 白名单与边界（错误信息仅含字段路径，不回显值）。 */
export declare function validatePatch(input: unknown, cfg: Config, poolSize?: number): PatchValidation;
export interface ApplyPatchContext {
    key: string;
    roots: string[];
    now: number;
    defaultAutoPullMode: AutoPullMode;
}
/** 纯函数应用 patch（12 A13 第 [1][3] 步）：数组整体替换、保留已有条目的 source/since。 */
export declare function applyWorkspacePatch(current: WorkspaceProfile | null, patch: WorkspacePatch, ctx: ApplyPatchContext): WorkspaceProfile;
export declare function isProfileTooLarge(profile: WorkspaceProfile): boolean;
/** 收紧判定：新增 denied ∪ scope 缩小 ∪ 删除（相对该 profile 上一版本）；仅此需下一步对账移除。 */
export declare function isTightening(prev: WorkspaceProfile | null, next: WorkspaceProfile | null): boolean;
