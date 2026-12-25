import { PoolRebuildLayer } from './pool-rebuild.js';
export declare abstract class PoolDeclareLayer extends PoolRebuildLayer {
    /** 声明（可早于注册）；返回幂等撤销函数。 */
    declare(manifestInput: unknown): () => void;
    /** 某 plugin.id 已无任何声明时清理高水位/版本与未消费的挂起可用性（下次声明视为新一代）。 */
    protected clearPluginIfUnused(pluginId: string): void;
    /** 上报单工具可用性（按 plugin.id 维度高水位判定 revision）。 */
    reportAvailability(input: unknown): () => void;
    reportAvailabilityBatch(reports: unknown[]): () => void;
    /** 清理超时挂起声明（A2：60 s TTL）。 */
    sweepPending(): number;
    protected expirePending(name: string): void;
    /** 测试/内部：当前是否有挂起声明。 */
    pendingCount(): number;
}
