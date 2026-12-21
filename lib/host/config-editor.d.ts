/**
 * 官方配置编辑器（`ctx.configEditor`）的可选适配器（v1.16）：
 * - 能力探测优先：旧宿主或未挂载 `dsh-config-editor` 时返回 supported=false，面板保存退化为运行时热更新；
 * - 宿主提供时以 profile patch 持久化完整配置并交由官方 Loader 校验/热重载，不在插件内私写宿主配置；
 * - 所有宿主调用均可抛错隔离，持久化失败不影响内存态配置生效，也不把宿主异常细节泄露给浏览器。
 */
export declare const PLUGIN_NAME = "dsh-plugin-anicgate";
export interface ConfigPersistenceInfo {
    supported: boolean;
}
export interface ConfigPersistenceResult {
    persisted: boolean;
    reason?: 'unavailable' | 'failed';
}
export interface ConfigPersistenceFace {
    info(): ConfigPersistenceInfo;
    persist(nextConfig: Record<string, unknown>): Promise<ConfigPersistenceResult>;
}
export interface ConfigHostFace {
    get?: (name: string, strict?: boolean) => unknown;
    fiber?: unknown;
    configEditor?: unknown;
    logger?: {
        warn?: (msg: string) => void;
    };
    [key: string]: unknown;
}
/** 创建宿主配置持久化适配器；返回对象可安全传给面板桥。 */
export declare function createHostConfigPersistence(host: ConfigHostFace): ConfigPersistenceFace;
