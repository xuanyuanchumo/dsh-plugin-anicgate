/**
 * C1/C2 公共契约：插件端与面板端只做类型导入（`dsh-plugin-anicgate/types`，对应标准导出键 `./types`）。
 * 本文件零宿主依赖、零 Node 依赖，可被浏览器类型检查引用。
 */
export type AvailabilityReason = 'PLUGIN_DISABLED' | 'SETUP_REQUIRED' | 'ENV_MISSING' | 'PERMISSION_DENIED' | 'SERVICE_DOWN' | 'WORKSPACE_SCOPE' | 'FILE_CONTEXT' | 'RATE_LIMITED' | 'UNKNOWN';
export interface ToolManifest {
    schemaVersion: 1;
    plugin: {
        id: string;
        version: string;
    };
    tool: {
        name: string;
    };
    tags: string[];
    /** 可选筛选关键词（1～8 个，2～24 字符，^[\p{L}\p{N}_-]+$）。 */
    keywords?: string[];
    hints?: {
        baseCandidate?: boolean;
        autoUnlock?: boolean;
        unlockPolicy?: 'auto' | 'manual';
    };
}
export interface ToolAvailability {
    toolName: string;
    available: boolean;
    reasonCode?: AvailabilityReason;
    reasonText?: string;
    revision: number;
    checkedAt: string;
}
/** v1.20：未纳管宿主工具的治理策略（progressive=默认动态渐进披露）。 */
export type UnmanagedPolicy = 'progressive' | 'pass-through' | 'deny';
