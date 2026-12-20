/** 面板 HTTP 桥配置：与网关核心配置同属单包根 Config 的 `bridge` 子树。 */
export interface BridgeConfig {
    enabled: boolean;
    maxBodyBytes: number;
    timeoutMs: number;
    writeRatePerSec: number;
    writeRateBurst: number;
    readRatePerSec: number;
    readRateBurst: number;
}
export declare const DEFAULT_BRIDGE_CONFIG: BridgeConfig;
export declare const BRIDGE_LIMITS: {
    readonly maxBodyBytes: {
        readonly min: 1024;
        readonly max: number;
    };
    readonly timeoutMs: {
        readonly min: 100;
        readonly max: 120000;
    };
    readonly writeRatePerSec: {
        readonly min: 1;
        readonly max: 1000;
    };
    readonly writeRateBurst: {
        readonly min: 1;
        readonly max: 2000;
    };
    readonly readRatePerSec: {
        readonly min: 1;
        readonly max: 1000;
    };
    readonly readRateBurst: {
        readonly min: 1;
        readonly max: 2000;
    };
};
/** 配置归一化与边界钳制（用于运行时动态配置与防御性读取，不可信输入）。 */
export declare function normalizeBridgeConfig(raw: unknown): BridgeConfig;
