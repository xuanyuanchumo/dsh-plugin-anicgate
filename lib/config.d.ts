import type { AdapterMode, AutoPullMode, UnmanagedPolicy } from './contracts.js';
import { type BridgeConfig } from './bridge/config.js';
export interface WorkspaceConfig {
    enabled: boolean;
    matchMode: 'exact' | 'nearest-ancestor';
    storeDir: string;
    maxWorkspaces: number;
    maxPinnedTools: number;
    maxDeniedTools: number;
    applyMode: 'next-session' | 'immediate';
    autoPull: {
        mode: AutoPullMode;
        minCalls: number;
        minSessions: number;
        windowDays: number;
        cooldownDays: number;
        maxPerWeek: number;
        idleDemoteDays: number;
    };
}
/** v1.25：本地持久化与缓存策略（统一落在 workspace.storeDir / <DSH_HOME>/tool-gateway）。 */
export interface PersistenceConfig {
    enabled: boolean;
    cacheEnabled: boolean;
    auditEnabled: boolean;
    /** 会话快照保留时长（小时）；超时快照在加载/保存时清理。 */
    sessionTtlHours: number;
    /** 磁盘保留的会话快照最大条数（按最近活动时间裁剪，不影响当前活跃会话）。 */
    maxSessionSnapshots: number;
    /** 状态聚合写盘防抖（毫秒）；dispose 时强制 flush。 */
    flushDebounceMs: number;
}
export interface Config {
    enabled: boolean;
    mode: AdapterMode;
    failMode: 'open' | 'closed';
    unmanagedPolicy: UnmanagedPolicy;
    /** v1.24：准入策略；open 为默认（激活不受工具数/token 限制），legacy-cap 显式恢复旧硬上限。 */
    admissionPolicy?: 'open' | 'legacy-cap';
    /** v1.20：progressive 模式下启用轻量发现/激活入口工具 gateway_tools。 */
    discoveryToolEnabled: boolean;
    /** v1.20：progressive 模式下当无显式 base 与 hint base 时自动常驻只读发现类核心工具。 */
    autoBaseEnabled: boolean;
    /** v1.22：继承会话 Agent Preset 作用域，自动常驻与发现/激活只覆盖该会话真实可见工具。 */
    presetAwareEnabled: boolean;
    /** v1.29：open 准入下把会话 Agent Preset 包含的官方工具集作为最小常驻集（其余工具保持动态发现/激活）。 */
    presetToolsetBaseEnabled: boolean;
    /** v1.22：会话内调用频率达到 promoteAfterCalls 的工具自动晋升基础常驻集。 */
    dynamicBaseEnabled: boolean;
    promoteAfterCalls: number;
    /** v1.22：按当前基础集体量动态计算会话有效预算（受 maxActiveTools/maxActiveTokens 硬上限约束）。 */
    dynamicBudgetEnabled: boolean;
    dynamicBudgetReserveRatio: number;
    maxPoolTools: number;
    baseTools: string[];
    maxBaseTools: number;
    allowEmptyBase: boolean;
    maxActiveTools: number;
    maxActiveTokens: number;
    maxUnlockPerStep: number;
    tokenWarnRatio: number;
    filterEnabled: boolean;
    filterMode: 'rules' | 'rules+keywords';
    autoUnlock: boolean;
    autoUnlockThreshold: number;
    unlockCooldownSteps: number;
    synonyms: Record<string, string[]>;
    toolKeywords: Record<string, string[]>;
    guardEnabled: boolean;
    fallbackGuard: 'pre-execute' | 'none';
    ptcPolicy: 'relax' | 'ignore';
    debounceMs: number;
    maxSessions: number;
    audit: {
        retentionDays: number;
        maxEntries: number;
        logToHost: boolean;
    };
    metrics: {
        stepBufferSize: number;
        churnWarnPer20Steps: number;
    };
    statusToolEnabled: boolean;
    workspace: WorkspaceConfig;
    /** v1.25：持久化与缓存（会话快照 / 工具池元数据缓存 / 审计落盘）。 */
    persistence: PersistenceConfig;
    /** 单包内置面板桥配置（仅宿主提供 webServer 时生效）。 */
    bridge: BridgeConfig;
}
/** 内置中英同义词表（标签 → 同义词；每项最多 16 词；用于动态推断未纳管工具与消息打分）。 */
export declare const DEFAULT_SYNONYMS: Readonly<Record<string, readonly string[]>>;
export declare const DEFAULT_CONFIG: Config;
/** v1.24：默认开放准入；仅显式 legacy-cap 保留旧硬上限语义。 */
export declare function isOpenAdmission(cfg: Pick<Config, 'admissionPolicy'>): boolean;
export interface ConfigResult {
    ok: boolean;
    config: Config;
    errors: string[];
}
/**
 * 校验并合并配置（未知字段拒绝；非法值不进入结果）。
 * `fallback` 用于热更新：`patch` 按嵌套对象浅合并到当前配置后统一校验。
 */
export declare function normalizeConfig(input: unknown, fallback?: Config): ConfigResult;
/** 将配置输出为可序列化的普通对象（用于 GET /config）。 */
export declare function exportConfig(config: Config): Record<string, unknown>;
