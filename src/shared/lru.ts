/**
 * 有界 TTL-LRU 缓存（O(1) 均摊读写，Map 插入序即最近使用序）。
 * - 单一 owner：由 PoolRegistry / GatewayCore 实例持有，禁止模块级单例；
 * - 统计命中/未命中/过期/淘汰次数，供 status 与诊断观测；
 * - `capacity=0` 表示不限制容量（仅受 TTL 与调用方数据体量约束）。
 */
export interface CacheStats {
  hits: number
  misses: number
  expired: number
  evictions: number
  size: number
  capacity: number
}

interface CacheEntry<V> {
  value: V
  expiresAt: number
}

export class TtlLruCache<K, V> {
  private readonly map = new Map<K, CacheEntry<V>>()
  private hits = 0
  private misses = 0
  private expired = 0
  private evictions = 0

  constructor(
    private capacity: number,
    private readonly ttlMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.capacity = Math.max(0, Math.floor(capacity))
  }

  resize(capacity: number): void {
    this.capacity = Math.max(0, Math.floor(capacity))
    this.trim()
  }

  get(key: K): V | undefined {
    const hit = this.map.get(key)
    if (!hit) {
      this.misses += 1
      return undefined
    }
    if (hit.expiresAt <= this.now()) {
      this.map.delete(key)
      this.expired += 1
      this.misses += 1
      return undefined
    }
    // 刷新最近使用序
    this.map.delete(key)
    this.map.set(key, hit)
    this.hits += 1
    return hit.value
  }

  peek(key: K): V | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (hit.expiresAt <= this.now()) return undefined
    return hit.value
  }

  set(key: K, value: V, ttlMs = this.ttlMs): void {
    if (this.map.has(key)) this.map.delete(key)
    this.map.set(key, { value, expiresAt: this.now() + Math.max(0, ttlMs) })
    this.trim()
  }

  delete(key: K): boolean {
    return this.map.delete(key)
  }

  clear(): void {
    this.map.clear()
  }

  size(): number {
    this.purgeExpired()
    return this.map.size
  }

  entries(): Array<[K, V]> {
    this.purgeExpired()
    const out: Array<[K, V]> = []
    for (const [k, e] of this.map) out.push([k, e.value])
    return out
  }

  stats(maxScan = Number.POSITIVE_INFINITY): CacheStats {
    this.purgeExpired(maxScan)
    return {
      hits: this.hits,
      misses: this.misses,
      expired: this.expired,
      evictions: this.evictions,
      size: this.map.size,
      capacity: this.capacity,
    }
  }

  private purgeExpired(maxScan = Number.POSITIVE_INFINITY): void {
    const now = this.now()
    let scanned = 0
    for (const [k, e] of this.map) {
      if (scanned >= maxScan) break
      scanned += 1
      if (e.expiresAt <= now) {
        this.map.delete(k)
        this.expired += 1
      }
    }
  }

  private trim(): void {
    if (this.capacity <= 0) return
    while (this.map.size > this.capacity) {
      const first = this.map.keys().next().value as K | undefined
      if (first === undefined) break
      this.map.delete(first)
      this.evictions += 1
    }
  }
}
