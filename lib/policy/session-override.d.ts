/** v1.39：会话级最小工具集覆盖纯函数（decideStep 与求解器共享同一优先级语义）。 */
import type { PoolSnapshot } from '../model/types.js';
export interface SessionOverrideInfo {
    removed: ReadonlySet<string>;
    added: readonly string[];
}
export interface OverrideEnv {
    pool: PoolSnapshot;
    universe: ReadonlySet<string> | null;
    denied: ReadonlySet<string>;
    allowed: ReadonlySet<string> | null;
    internal: ReadonlySet<string>;
}
export declare function sessionOverrideInfo(override: {
    mode: 'inherit' | 'custom';
    added: readonly string[];
    removed: readonly string[];
} | null | undefined, internal: ReadonlySet<string>): SessionOverrideInfo | null;
/** 在继承默认 base 上应用会话 delta：removed 移除非内部项，added 仅接受池内/预设域/允许/可用工具。 */
export declare function applyOverrideToBase(baseSet: readonly string[], info: SessionOverrideInfo, env: OverrideEnv): string[];
