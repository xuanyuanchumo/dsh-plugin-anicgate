import type { PoolSnapshot, ToolRecord } from '../model/types.js';
import { PoolDeclareLayer } from './pool-declare.js';
export { PoolDeclareLayer } from './pool-declare.js';
export type { PoolOptions, PoolDerivedCacheEntry, PoolCacheSnapshot } from './pool-base.js';
export { buildKeywords, normalizeKeyword, validateAvailability, validateManifest, type AvailabilityResult, type HostToolDef, type ManifestResult, } from './tool-def.js';
export declare class PoolRegistry extends PoolDeclareLayer {
    protected rebindKeywords(rec: ToolRecord): void;
    protected replaceRecord(rec: ToolRecord, patch: Partial<Omit<ToolRecord, 'name' | 'registrationOrder' | 'firstSeenAt'>>): void;
    protected refresh(): PoolSnapshot;
    /** 快照中的不可变 ToolRecord 副本：隔离内部可变记录，保证旧 PoolSnapshot 不被后续上报/重建改写。 */
    protected snapshotRecord(r: ToolRecord): ToolRecord;
    protected buildSnapshot(version: number): PoolSnapshot;
}
export type { PoolSnapshot };
