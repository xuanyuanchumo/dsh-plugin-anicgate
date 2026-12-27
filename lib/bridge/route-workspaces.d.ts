import { type Method, type Reply, type RouteContext } from './route-types.js';
export interface WorkspaceClass {
    kind: 'list' | 'detail' | 'suggestion' | 'preview' | 'sessions';
    idx?: string;
    allowed: Method[];
    write: boolean;
}
export declare function classifyWorkspaces(pathname: string): WorkspaceClass | null;
export declare function allowHeader(allowed: Method[]): Record<string, string>;
export declare function handleWorkspaces(ws: WorkspaceClass, ctx: RouteContext): Promise<Reply>;
