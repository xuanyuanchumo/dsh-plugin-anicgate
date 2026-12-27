import { type ExactGroup } from './route-types.js';
export * from './route-types.js';
export { allowHeader, classifyWorkspaces, handleWorkspaces, type WorkspaceClass, } from './route-workspaces.js';
export { classifySession, handleSession, type SessionClass } from './route-sessions.js';
export declare function buildExactGroups(): ExactGroup[];
export declare const EXACT_GROUPS: readonly ExactGroup[];
export declare const EXACT_BY_PATH: Map<string, ExactGroup>;
