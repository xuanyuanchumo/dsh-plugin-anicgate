interface Histogram {
  count: number
  sum: number
  min: number
  max: number
  samples: number[]
}

/** 轻量指标：计数器 + 有界直方图（p50/p95 由最近样本近似）。 */
export class Metrics {
  private counters = new Map<string, number>()
  private histograms = new Map<string, Histogram>()

  private static keyOf(name: string, labels?: Record<string, string>): string {
    if (!labels) return name
    const parts = Object.keys(labels)
      .sort()
      .map((k) => `${k}=${labels[k]}`)
    return parts.length > 0 ? `${name}{${parts.join(',')}}` : name
  }

  inc(name: string, labels?: Record<string, string>, delta = 1): void {
    const key = Metrics.keyOf(name, labels)
    this.counters.set(key, (this.counters.get(key) ?? 0) + delta)
  }

  observe(name: string, value: number): void {
    const h = this.histograms.get(name) ?? {
      count: 0,
      sum: 0,
      min: Number.POSITIVE_INFINITY,
      max: Number.NEGATIVE_INFINITY,
      samples: [],
    }
    h.count += 1
    h.sum += value
    if (value < h.min) h.min = value
    if (value > h.max) h.max = value
    h.samples.push(value)
    if (h.samples.length > 256) h.samples.shift()
    this.histograms.set(name, h)
  }

  counter(name: string): number {
    return this.counters.get(name) ?? 0
  }

  snapshot(): Record<string, number> {
    const out: Record<string, number> = {}
    for (const [k, v] of this.counters) out[k] = v
    for (const [name, h] of this.histograms) {
      const sorted = [...h.samples].sort((a, b) => a - b)
      const pick = (q: number): number =>
        sorted.length === 0
          ? 0
          : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
      out[`${name}_count`] = h.count
      out[`${name}_sum_ms`] = Math.round(h.sum * 100) / 100
      out[`${name}_p50_ms`] = Math.round(pick(0.5) * 100) / 100
      out[`${name}_p95_ms`] = Math.round(pick(0.95) * 100) / 100
      out[`${name}_max_ms`] = Math.round(h.max * 100) / 100
    }
    return out
  }
}
