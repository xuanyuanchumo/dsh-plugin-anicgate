/**
 * v1.20：未纳管宿主工具的动态元数据推断（纯函数、无静态工具/插件清单）。
 * - 标签：宿主标签 ∪ 同义词表命中（工具名 camelCase/snake_case 词元 + 描述）；
 * - 关键词：名称词元 ∪ 配置 toolKeywords ∪ 描述中高信号词（仅未纳管工具，上限内）；
 * - 风险：仅对未纳管工具，以显式高风险英文/中文词元推断 manual-only（不误伤 write/edit/patch 等普通写工具）；
 * - 全部结果受字符集与数量上限约束，可安全用于打分与面板展示。
 */
import type { Config } from '../config.js';
/** 自动常驻基础集的核心标签（只读/读取/文件类）；写入与执行类默认不常驻。 */
export declare const AUTO_BASE_TAGS: readonly string[];
export declare const AUTO_BASE_EXCLUDED_TAGS: readonly string[];
/** 自动常驻候选上限（独立于 maxBaseTools，避免全量搜索/文件工具挤占 token 预算）。 */
export declare const AUTO_BASE_MAX = 6;
/**
 * 为未纳管工具推断标签（宿主标签优先，其次按 cfg.synonyms 顺序推断，最多 8 个）。
 * 输入 name 支持 camelCase；description 可为空（此时仅凭名称词元推断）。
 */
export declare function deriveUnmanagedTags(name: string, description: string, hostTags: readonly string[] | undefined, cfg: Config): string[];
/**
 * 从工具描述提取高信号检索词（仅未纳管工具；去重、去停用词、去名称词元，最多 12 个）。
 * 支持英文/数字词元与 2–8 字中文短语；不生成自由文本，全部通过关键词字符集校验。
 */
export declare function deriveDescriptionKeywords(name: string, description: string, extra?: readonly string[]): string[];
/**
 * 未纳管工具是否应视为高风险（仅显式高风险动作词元/宿主 destructive 标签）。
 * 刻意只检查工具名词元而不扫描描述正文：避免 `write`/`edit` 描述中的
 * “overwrite an existing file” 被误判为仅手动解锁，普通写工具仍可按需解锁/激活。
 */
export declare function inferUnmanagedRisky(name: string, _description: string, tags: readonly string[]): boolean;
export declare function isProgressive(cfg: Config): boolean;
/** 未纳管工具在 progressive 模式下是否按已托管工具治理（可打分/反馈/发现激活）。 */
export declare function isGovernedUnmanaged(rec: {
    manifestStatus: string;
}, cfg: Config): boolean;
/**
 * 是否 manual-only（仅手动解锁）：
 * - 已纳管：manifest.hints.unlockPolicy === 'manual'；
 * - progressive 未纳管：显式高风险动作词/宿主 destructive 标签（write/edit/patch 不算）。
 */
export declare function isManualOnly(rec: {
    name: string;
    description: string;
    tags: readonly string[];
    manifestStatus: string;
    manifest?: {
        hints?: {
            unlockPolicy?: 'auto' | 'manual';
        };
    } | null;
}, cfg: Config): boolean;
/** 是否允许自动解锁（排除 manual 与 manifest.autoUnlock=false）。 */
export declare function isAutoUnlockEligible(rec: {
    name: string;
    description: string;
    tags: readonly string[];
    manifestStatus: string;
    manifest?: {
        hints?: {
            autoUnlock?: boolean;
            unlockPolicy?: 'auto' | 'manual';
        };
    } | null;
}, cfg: Config): boolean;
/**
 * 自动常驻基础集的确定性排序键：
 * 得分越高越优先（read=3、file=2，其它核心标签不计分），再按 pluginId、name 字典序。
 * 仅未纳管、可用、非 manual/destructive、且命中 AUTO_BASE_TAGS 且不含排除标签的工具入选。
 */
export declare function autoBaseScore(rec: {
    name: string;
    pluginId: string | null;
    tags: readonly string[];
    manifestStatus?: string;
}): number;
export interface AutoBaseCandidate {
    name: string;
    pluginId: string | null;
    tags: readonly string[];
    manifestStatus?: string;
    registered?: boolean;
    availability?: {
        available: boolean;
    } | null;
    /** v1.24：宿主官方插件工具（动态目录来源；仅官方核心参与最小初始注入）。 */
    official?: boolean;
}
export declare function pickAutoBase(all: readonly AutoBaseCandidate[], progressive: boolean, enabled: boolean): string[];
/** v1.22：预设作用域内找不到 read/file 核心时，允许自动常驻的只读网络/检索工具上限。 */
export declare const AUTO_BASE_PRESET_FALLBACK_MAX = 3;
/**
 * v1.22：预设感知自动常驻。
 * 1. 仅在会话 Preset 真实可见的工具集合 `universe` 内挑选 read/file 核心（沿用 pickAutoBase 规则与上限）；
 * 2. 若该作用域没有 read/file 核心（如 chat 预设仅暴露 web_search/web_fetch），回退挑选最多 3 个
 *    search/web/read 类只读工具，避免强制多轮 gateway_tools 发现；
 * 3. 仍无合格候选则返回空（由内部入口 gateway_tools 承担发现，不注入作用域外工具）。
 */
export declare function pickPresetAutoBase(all: readonly AutoBaseCandidate[], universe: ReadonlySet<string>, progressive: boolean, enabled: boolean): string[];
/** v1.24：开放准入下的最小官方核心注入上限（read / 文件检索 / 图片读取角色覆盖）。 */
export declare const AUTO_BASE_OPEN_MAX = 4;
/** v1.24：不允许进入最小初始注入的辅助/执行/网络/知识类标签。 */
export declare const AUTO_BASE_OPEN_EXCLUDED_TAGS: readonly string[];
/**
 * v1.24：开放准入的官方核心最小注入。
 * - 仅官方来源工具可入选，不维护静态工具名表；
 * - 按能力角色覆盖去重：read 最多 1、image-read 最多 1、file-search 最多 2；
 * - 排除写入/执行/网络/知识库/环境/运行时/MCP 等辅助类标签；
 * - 无合格候选返回空（基础集仅内部入口），不回退第三方搜索/读取工具。
 */
export declare function pickOfficialCoreAutoBase(all: readonly AutoBaseCandidate[], universe: ReadonlySet<string> | null, progressive: boolean, enabled: boolean): string[];
