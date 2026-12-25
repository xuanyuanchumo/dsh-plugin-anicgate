import type { PoolSnapshot } from '../model/types.js';
import { type HostToolDef } from './tool-def.js';
import { PoolRegistryBase } from './pool-base.js';
export declare abstract class PoolRebuildLayer extends PoolRegistryBase {
    /** 由宿主工具定义重建池（同步、纯计算；异常由调用方兜底）。 */
    rebuild(defs: readonly HostToolDef[]): PoolSnapshot;
}
