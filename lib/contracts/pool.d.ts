export interface PoolEntry {
    name: string;
    managed: boolean;
    available: boolean;
    reasonCode?: string;
    tokens: number | null;
    tags: string[];
    baseCandidate: boolean;
    state: 'active' | 'suspended' | 'denied' | 'absent' | 'manual';
    /** v1.10：state='denied' 时的来源（user=手动禁用，workspace=工作空间策略禁止）。 */
    deniedBy?: 'user' | 'workspace';
    pluginId: string | null;
    /** v1.20：未纳管工具在 progressive 模式下由动态推断纳管（标签/关键词/风险推断）。 */
    inferred?: boolean;
}
/** v1.19：宿主本地化文本（zh/en，UI 按当前语言回退）。 */
export interface LocalizedPluginText {
    zh?: string;
    en?: string;
}
export type PoolPluginPhase = 'active' | 'loading' | 'pending' | 'failed' | 'unloading' | null;
export type PoolPluginOrigin = 'official' | 'installed' | 'runtime' | 'preset';
/** v1.19：工具池插件目录条目（来自宿主插件清单，结合当前工具池计数）。 */
export interface PoolPluginInfo {
    pluginId: string;
    title: LocalizedPluginText;
    description?: LocalizedPluginText;
    version?: string;
    /** 宿主提供的 base64 image data URL（服务端已白名单校验与截断）。 */
    icon?: string;
    enabled: boolean;
    phase: PoolPluginPhase;
    origin: PoolPluginOrigin;
    installed: boolean;
    /** 包含该插件的 Agent Preset id 列表（最多 8 个）。 */
    presets?: string[];
    toolCount: number;
    availableCount: number;
    managedCount: number;
}
/** GET /pool/plugins 的 data：宿主已安装插件目录与工具池分组元数据。 */
export interface PoolPluginsEnvelope {
    supported: boolean;
    sources: string[];
    capturedAt: number;
    hostPluginTotal: number;
    hostPluginActive: number;
    hostPluginInstalled: number;
    unownedCount: number;
    plugins: PoolPluginInfo[];
}
