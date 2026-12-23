import type { AutoPullMode, WorkspaceDetail, WorkspaceMode, WorkspacePatch, WorkspacePreview, WorkspaceProfile, WorkspaceScope, WorkspaceSummary } from '../contracts.js';
import type { Config } from '../config.js';
import type { PoolSnapshot, ToolRecord } from '../model/types.js';
import { type WorkspaceIndexEntry, type WorkspaceView } from './types.js';
export declare function cloneScope(scope: WorkspaceScope): WorkspaceScope;
export declare function inScope(rec: Pick<ToolRecord, 'name' | 'pluginId' | 'tags'>, scope: WorkspaceScope): boolean;
/** 测试辅助：清空视图缓存。 */
export declare function clearViewCache(): void;
/**
 * 工作空间视图合成（12 A12，纯函数）：`seed = ((P(w) ∪ B) ∩ P_av) ∩ E(w)`。
 * `mode='inherit'`（或缺省）时等价于 inherit 全量允许 + 无 pinned/denied。
 */
export declare function composeWorkspaceView(index: string | null, prof: WorkspaceProfile | null, storeRevision: number, pool: PoolSnapshot, cfg: Config): WorkspaceView;
/**
 * v1.13：按“收紧即时、放宽下个会话”合成会话有效视图（P-07/U-12）。
 * 冻结视图保留上次快照生效的允许/禁止与常驻；当前视图新增的收紧立即生效，
 * 而冻结时已存在但被旧策略排除的工具（范围放宽/解除禁止）继续阻塞到新会话。
 * 冻结之后新注册/新可用的工具不在 frozenAvailable 中，按当前策略正常参与筛选。
 */
export declare function mergeDeferredWorkspaceView(frozen: WorkspaceView, current: WorkspaceView, frozenAvailable: ReadonlySet<string>, pool: PoolSnapshot, cfg: Config): WorkspaceView;
/** 视图 → WorkspacePreview（04 §3.3 / 12 A17）。 */
export declare function projectPreview(view: WorkspaceView): WorkspacePreview;
export declare function projectSummary(entry: WorkspaceIndexEntry, prof: WorkspaceProfile | null, view: WorkspaceView, sessionCount: number): WorkspaceSummary;
export interface UsageWindowRow {
    calls: number;
    sessions: number;
}
export declare function projectDetail(entry: WorkspaceIndexEntry, prof: WorkspaceProfile | null, view: WorkspaceView, pool: PoolSnapshot, cfg: Config, usage: ReadonlyMap<string, UsageWindowRow>, sessionCount: number): WorkspaceDetail;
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
export declare function sortProfilesByIndex(entries: WorkspaceIndexEntry[]): WorkspaceIndexEntry[];
export declare function modeOrDefault(mode: WorkspaceMode | undefined): WorkspaceMode;
