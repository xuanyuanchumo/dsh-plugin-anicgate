/**
 * v1.17：DSH 宿主工作区只读投影。
 *
 * 官方 `ctx.workspaceRegistry.list()` 返回 `Workspace` 实体（id/path/title/createdAt/updatedAt/sessionIds）。
 * 网关只读取展示所需字段，不创建/修改/删除宿主工作区，也不读取会话正文；`sessionIds.length`
 * 作为宿主侧会话计数（实体 getter 已按 header cwd 过滤）。任何缺失/异常都降级为空列表。
 */
export interface HostWorkspaceFact {
    readonly id: string;
    readonly path: string;
    readonly title: string;
    readonly createdAt?: string;
    readonly updatedAt?: string;
    readonly sessionCount: number;
}
export interface HostWorkspaceSource {
    supported(): boolean;
    read(): readonly HostWorkspaceFact[];
}
export interface HostWorkspaceHost {
    workspaceRegistry?: unknown;
    get?: (name: string, strict?: boolean) => unknown;
}
export declare function readHostWorkspaces(host: HostWorkspaceHost): HostWorkspaceFact[];
export declare function createHostWorkspaceSource(host: HostWorkspaceHost): HostWorkspaceSource;
