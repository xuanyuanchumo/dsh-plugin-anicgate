/**
 * v1.31：可见集与宿主回读纯函数域（从 gateway/core.ts 的 visibleSetOf / computeVisible / hostUniverseKey /
 * denyKeyOf / readHostVisibleNames 拆分）。
 * 只做集合运算与宿主快照读取，不修改会话状态、不写审计/指标；状态写入（presetScopeNames/seenHostNames）
 * 仍由 GatewayCore.computeVisible 执行，保证副作用边界与 v1.30 一致。
 */
import type { Config } from '../config.js';
import type { PoolSnapshot, SessionState } from '../model/types.js';
import type { WorkspaceView } from '../workspace/types.js';
/** 从宿主 `tools.getAll()` 返回值提取工具名（字符串或 `{ name }` 对象）；调用失败/不可读返回 null。 */
export declare function readHostVisibleNamesFromTools(tools: unknown): string[] | null;
/**
 * 计算会话可见基础集：activeSet ∪ 可用内部入口 ∪ pass-through 未纳管/溢出工具；
 * 最后剔除未注册（且非内部入口/溢出）的残留项。
 */
export declare function computeVisibleSet(state: SessionState, view: WorkspaceView | null, pool: PoolSnapshot, unmanagedPolicy: Config['unmanagedPolicy']): Set<string>;
/** 合并池名、溢出名、宿主源名、作用域名与额外观测名（去重，保持首次出现顺序）。 */
export declare function mergeVisibleNames(pool: PoolSnapshot, sourceNames: readonly string[], scopeNames: readonly string[], extraSeen: Iterable<string>): string[];
/**
 * v1.21：progressive/deny 下把活跃 Agent 作用域工具（尚未进入池快照的预设/CUA 动态工具）补入可见集，
 * 避免 deny 名单缺项造成可见性泄漏；pass-through 同步放行未纳管项。
 */
export declare function addPassThroughScopeVisible(visible: Set<string>, state: SessionState, view: WorkspaceView | null, pool: PoolSnapshot, scopeNames: readonly string[]): void;
export interface HostUniverseKeyInput {
    pool: PoolSnapshot;
    sourceNames: readonly string[];
    scopeNames: readonly string[];
    extraSeen?: ReadonlySet<string>;
    exempt?: ReadonlySet<string>;
}
/** 宿主全集指纹键：合并各来源名、剔除 host-exempt 后排序拼接（防豁免工具异步变化触发 restrict 回环）。 */
export declare function buildHostUniverseKey(input: HostUniverseKeyInput): string;
/** deny 名单指纹键（稳定排序后的 NUL 拼接）。 */
export declare function buildDenyKey(visible: ReadonlySet<string>, allNames: readonly string[]): string;
