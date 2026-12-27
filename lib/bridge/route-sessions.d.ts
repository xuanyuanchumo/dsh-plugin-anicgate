import { type Method, type Reply, type RouteContext } from './route-types.js';
export interface SessionClass {
    kind: 'detail' | 'toolset';
    ref: string;
    allowed: Method[];
    write: boolean;
}
export declare function classifySession(pathname: string): SessionClass | null;
export declare function handleSession(sc: SessionClass, ctx: RouteContext): Promise<Reply>;
