/** 单个宿主工作区会话成员投影（不透明引用 + 可选预设/创建时间）。 */
export interface HostSessionFact {
    readonly ref: string;
    readonly presetId?: string;
    readonly createdAt?: string;
}
export interface HostWorkspaceFact {
    readonly id: string;
    readonly path: string;
    readonly title: string;
    readonly createdAt?: string;
    readonly updatedAt?: string;
    readonly sessionCount: number;
    /** 有序成员列表（受上限保护；完整成员数见 sessionCount）。 */
    readonly sessions?: readonly HostSessionFact[];
}
export interface HostWorkspaceSource {
    supported(): boolean;
    read(): readonly HostWorkspaceFact[];
}
export interface HostWorkspaceHost {
    workspaceRegistry?: unknown;
    get?: (name: string, strict?: boolean) => unknown;
}
export declare const HOST_WORKSPACE_SESSION_FACT_MAX = 2000;
export declare function readHostWorkspaces(host: HostWorkspaceHost): HostWorkspaceFact[];
export declare function createHostWorkspaceSource(host: HostWorkspaceHost): HostWorkspaceSource;
