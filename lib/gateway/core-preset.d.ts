import { type HostToolDef } from '../pool/pool.js';
import { type PresetScopeSources } from './preset-scope.js';
import { type SessionEntry } from '../session/session.js';
import { type AgentLike } from './core-helpers.js';
import { GatewayCoreConfigPool } from './core-config-pool.js';
export declare abstract class GatewayCorePreset extends GatewayCoreConfigPool {
    /** v1.30：组装预设作用域纯函数域输入（宿主作用域快照 + 内部入口 + 开关）。 */
    protected presetSources(): PresetScopeSources;
    /** v1.22：宿主是否具备预设感知条件（委托 preset-scope 纯函数域）。 */
    protected presetAwareActive(): boolean;
    /** v1.29：会话 Agent Preset 包含的官方工具集（最小常驻集锚点，委托 preset-scope 纯函数域）。 */
    protected presetToolsetFor(entry: SessionEntry): string[];
    /** v1.29：当前配置下是否启用「预设官方工具集作为最小常驻集」（open 准入 + progressive + 开关开启）。 */
    protected presetToolsetBaseActive(): boolean;
    /** v1.22：解析并更新会话预设 id；返回是否发生变化。 */
    protected refreshSessionPreset(entry: SessionEntry, agent: AgentLike): boolean;
    /** v1.23：进入 PTC 直通状态（只记一次指标与审计，幂等）。 */
    protected markPtcBypass(entry: SessionEntry): void;
    /** v1.22：记录首次 restrict 前 Agent 真实可见工具（预设感知工作集锚点）。 */
    protected captureSessionUniverse(entry: SessionEntry, names: readonly string[]): void;
    /**
     * v1.23：判定会话是否为 PTC 投影（预设专属工具仅 `run_code` 程序入口；委托 preset-scope 纯函数域）。
     */
    protected isPtcProjection(entry: SessionEntry): boolean;
    /**
     * v1.22：计算会话预设真实作用域（委托 preset-scope 纯函数域）；null 表示不做预设过滤。
     */
    protected sessionUniverseFor(entry: SessionEntry): ReadonlySet<string> | null;
    /** v1.22：工具是否在本会话预设作用域内（无作用域过滤时恒为真）。 */
    protected isInSessionUniverse(entry: SessionEntry, name: string): boolean;
    /**
     * v1.22：宿主 `agent-preset/selected` 事件回调（会话在首次启动前切换/确认预设）。
     * 首步前若已按旧预设预置 restrict，则撤销后按新预设的全量可见工具重新捕获并预置。
     */
    onAgentPresetSelected(sessionId: string, presetId: string): void;
    /**
     * v1.20：宿主工具全集变化后（tools/change / 异步作用域采集完成），对已施加 restrict 的活跃会话
     * 立即重施约束。避免新注册工具在下一步前处于 deny 名单之外而泄漏可见；universeKey 去重防事件回环。
     */
    onHostToolsChanged(): void;
    /** v1.20：观测宿主定义中的 guidance 可读性与 deferLoading（首见记指标，不改变策略）。 */
    protected observeHostDefs(defs: readonly HostToolDef[]): void;
    protected sweepPending(): void;
}
