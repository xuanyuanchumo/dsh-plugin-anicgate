/**
 * v1.27：步骤摘要环形缓冲与 churn 告警（GW-FR-011 / GW-T-301）。
 * 步骤摘要不存消息原文与工具参数；只保存可见集规模、token 估算、指纹摘要与决策计数。
 * churn 模型（11 §2）：最近 20 步内有效可见集变更次数 > churnWarnPer20Steps 触发告警；
 * 同一高频区间每 20 步最多告警一次，避免逐步刷屏。
 */
export interface StepSummary {
    step: number;
    at: number;
    changed: boolean;
    visible: number;
    tokens: number;
    fingerprint: string;
    added: number;
    removed: number;
    blocked: number;
    candidates: number;
    workspace?: string;
}
export interface StepInput {
    changed: boolean;
    visible: number;
    tokens: number;
    fingerprint: string;
    added: number;
    removed: number;
    blocked: number;
    candidates: number;
    workspace?: string;
}
export interface ChurnWarning {
    step: number;
    window: number;
    changes: number;
    threshold: number;
}
export interface StepStats {
    recorded: number;
    changes: number;
    churnWarnings: number;
    buffered: number;
    max: number;
    threshold: number;
    windowChanges: number;
}
export declare class StepBuffer {
    private readonly maxSize;
    private readonly threshold;
    private readonly now;
    private items;
    private flags;
    private seq;
    private changeTotal;
    private warnTotal;
    private lastWarnStep;
    constructor(maxSize: () => number, threshold: () => number, now: () => number);
    record(input: StepInput, onChurn?: (info: ChurnWarning) => void): StepSummary;
    recent(limit?: number): StepSummary[];
    stats(): StepStats;
}
