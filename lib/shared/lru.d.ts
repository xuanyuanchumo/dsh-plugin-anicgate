/**
 * 有界 TTL-LRU 缓存（O(1) 均摊读写，Map 插入序即最近使用序）。
 * - 单一 owner：由 PoolRegistry / GatewayCore 实例持有，禁止模块级单例；
 * - 统计命中/未命中/过期/淘汰次数，供 status 与诊断观测；
 * - `capacity=0` 表示不限制容量（仅受 TTL 与调用方数据体量约束）。
 */
export interface CacheStats {
    hits: number;
    misses: number;
    expired: number;
    evictions: number;
    size: number;
    capacity: number;
}
export declare class TtlLruCache<K, V> {
    private capacity;
    private readonly ttlMs;
    private readonly now;
    private readonly map;
    private hits;
    private misses;
    private expired;
    private evictions;
    constructor(capacity: number, ttlMs: number, now?: () => number);
    resize(capacity: number): void;
    get(key: K): V | undefined;
    peek(key: K): V | undefined;
    set(key: K, value: V, ttlMs?: number): void;
    delete(key: K): boolean;
    clear(): void;
    size(): number;
    entries(): Array<[K, V]>;
    stats(maxScan?: number): CacheStats;
    private purgeExpired;
    private trim;
}
