/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：配置应用/热更新与工具池同步。 */
import type { ToolManifest } from '../contracts.js';
import { type Config } from '../config.js';
import type { PoolSnapshot } from '../model/types.js';
import { PoolRegistry, type HostToolDef } from '../pool/pool.js';
import { GatewayCoreBase } from './core-base.js';
export declare abstract class GatewayCoreConfigPool extends GatewayCoreBase {
    config(): Config;
    configRevisionNumber(): number;
    /** 启动/热更新配置（内部：已校验）。 */
    applyNormalizedConfig(next: Config, revision: number): void;
    /**
     * v1.28：持久化配置热切换闭环。
     * - 禁用态 → 启用：异步加载磁盘状态（已存在的活跃会话以内存为准，不回盖）；
     * - 启用 → 禁用：先把已累积的脏状态尽力落盘一次，再停止后续写盘；
     * - cacheEnabled / auditEnabled 热开启：从已加载状态生效，避免必须重启。
     */
    protected syncPersistenceConfig(prev: Config['persistence']): void;
    /** v1.9：dispatch-proxy 尚未实现（v2.0 路线），执行层明确回退为 scope-restrict，避免状态与实际不一致。 */
    protected effectiveModeOf(cfg: Config): 'scope-restrict' | 'observe-only';
    effectiveMode(): 'scope-restrict' | 'observe-only';
    /** 面板 PUT /config：合并→校验→应用；返回错误路径列表（失败不改动）。 */
    patchConfig(patch: unknown): {
        ok: boolean;
        errors: string[];
        config?: Config;
        warnings?: string[];
    };
    /** v1.9：订阅热更新后的配置（用于 statusToolEnabled 等需要动态注册/注销宿主能力的字段）。 */
    onConfigUpdated(fn: (next: Config, prev: Config) => void): () => void;
    declare(manifest: ToolManifest): () => void;
    reportAvailability(report: Parameters<PoolRegistry['reportAvailability']>[0]): () => void;
    reportAvailabilityBatch(reports: Parameters<PoolRegistry['reportAvailabilityBatch']>[0]): () => void;
    /** v1.13：index.ts 收到 tools/change 时标记事件通道已生效，关闭每步轮询兜底。 */
    noteToolsChange(): void;
    /** 宿主无 tools/change 或事件尚未到达时，按 50 ms 节流在 pre-step 比对一次池快照。 */
    protected pollPoolIfDue(): void;
    /**
     * v1.13：消费宿主 session/event(workspace-root/change) 提示位（GW-FR-023）。
     * 每步解析仍直接读取 workingDirectory/header.cwd 兜底；事件仅作下一步刷新标记与可观测计数。
     */
    onSessionEvent(session: unknown, event: unknown): void;
    /** 从宿主 tools.getAll() 拉取定义并重建池（异常保留旧快照）。 */
    refreshPoolFromTools(): PoolSnapshot;
    /**
     * v1.17：应用异步采集合并后的完整工具定义（根 ∪ 预设作用域 ∪ 活跃 Agent）。
     * index.ts 在启动/tools/change/agent 生命周期事件后调用；核心内部同步路径仍走 toolsSource 缓存。
     */
    applyToolDefs(defs: readonly HostToolDef[]): PoolSnapshot;
    /** v1.20：同步网关内部工具名（如 gateway_tools/gateway_status），始终优先常驻。 */
    setInternalTools(names: readonly string[]): void;
    /**
     * v1.22：更新宿主 Agent Preset → 作用域工具名映射（由 index.ts 异步采集后调用）。
     * 仅保留合法 presets id / 工具名并限制数量；映射变化时让会话在下一步按新作用域重算基础集。
     */
    setHostPresetTools(map: Record<string, readonly string[]> | null | undefined, rootTools?: readonly string[] | null): void;
}
