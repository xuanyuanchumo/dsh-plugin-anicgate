/** 轻量指标：计数器 + 有界直方图（p50/p95 由最近样本近似）。 */
export declare class Metrics {
    private counters;
    private histograms;
    private static keyOf;
    inc(name: string, labels?: Record<string, string>, delta?: number): void;
    observe(name: string, value: number): void;
    counter(name: string): number;
    snapshot(): Record<string, number>;
}
