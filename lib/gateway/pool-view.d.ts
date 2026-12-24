/**
 * v1.30：面板工具池/插件目录投影纯函数域（从 gateway/core.ts 的 poolEntries / poolPlugins 拆分）。
 * 输入工具池快照、会话条目、工作空间视图、基础集与宿主插件目录，输出面板 DTO；不读写存储。
 */
import type { PoolEntry, PoolPluginsEnvelope } from '../contracts.js';
import type { Config } from '../config.js';
import type { HostPluginCatalog } from '../host/plugin-catalog.js';
import type { PoolSnapshot } from '../model/types.js';
import type { SessionEntry } from '../session/session.js';
import type { WorkspaceView } from '../workspace/types.js';
export interface PoolEntriesInput {
    cfg: Config;
    pool: PoolSnapshot;
    entry: SessionEntry | undefined;
    view: WorkspaceView | null;
    /** 当前会话基础集（entry 为 undefined 或 PTC 直通时为空集）。 */
    baseSet: ReadonlySet<string>;
}
/** 面板工具池列表（pool + 会话状态视图）。 */
export declare function buildPoolEntries(input: PoolEntriesInput): PoolEntry[];
/** 面板工具池插件目录：宿主已安装插件元数据 + 当前工具池分组计数（v1.19）。 */
export declare function buildPoolPlugins(entries: readonly PoolEntry[], catalog: HostPluginCatalog): PoolPluginsEnvelope;
