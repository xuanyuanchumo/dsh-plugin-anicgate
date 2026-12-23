/**
 * v1.27：步骤摘要环形缓冲与 churn 告警（GW-FR-011 / GW-T-301）。
 * 步骤摘要不存消息原文与工具参数；只保存可见集规模、token 估算、指纹摘要与决策计数。
 * churn 模型（11 §2）：最近 20 步内有效可见集变更次数 > churnWarnPer20Steps 触发告警；
 * 同一高频区间每 20 步最多告警一次，避免逐步刷屏。
 */
export interface StepSummary {
  step: number
  at: number
  changed: boolean
  visible: number
  tokens: number
  fingerprint: string
  added: number
  removed: number
  blocked: number
  candidates: number
  workspace?: string
}

export interface StepInput {
  changed: boolean
  visible: number
  tokens: number
  fingerprint: string
  added: number
  removed: number
  blocked: number
  candidates: number
  workspace?: string
}

export interface ChurnWarning {
  step: number
  window: number
  changes: number
  threshold: number
}

export interface StepStats {
  recorded: number
  changes: number
  churnWarnings: number
  buffered: number
  max: number
  threshold: number
  windowChanges: number
}

const CHURN_WINDOW = 20

export class StepBuffer {
  private items: StepSummary[] = []
  private flags: Array<0 | 1> = []
  private seq = 0
  private changeTotal = 0
  private warnTotal = 0
  private lastWarnStep = -Infinity

  constructor(
    private readonly maxSize: () => number,
    private readonly threshold: () => number,
    private readonly now: () => number,
  ) {}

  record(input: StepInput, onChurn?: (info: ChurnWarning) => void): StepSummary {
    this.seq += 1
    const max = Math.max(1, Math.min(10_000, Math.floor(this.maxSize())))
    const summary: StepSummary = {
      step: this.seq,
      at: this.now(),
      changed: input.changed,
      visible: Math.max(0, Math.floor(input.visible)),
      tokens: Math.max(0, Math.floor(input.tokens)),
      fingerprint: input.fingerprint.slice(0, 32),
      added: Math.max(0, Math.floor(input.added)),
      removed: Math.max(0, Math.floor(input.removed)),
      blocked: Math.max(0, Math.floor(input.blocked)),
      candidates: Math.max(0, Math.floor(input.candidates)),
      ...(input.workspace ? { workspace: input.workspace } : {}),
    }
    this.items.push(summary)
    if (this.items.length > max) this.items.splice(0, this.items.length - max)
    this.flags.push(summary.changed ? 1 : 0)
    if (this.flags.length > CHURN_WINDOW) this.flags.shift()
    if (summary.changed) this.changeTotal += 1
    if (this.flags.length === CHURN_WINDOW) {
      let changes = 0
      for (const f of this.flags) changes += f
      const threshold = Math.max(1, Math.floor(this.threshold()))
      if (changes > threshold && this.seq - this.lastWarnStep >= CHURN_WINDOW) {
        this.lastWarnStep = this.seq
        this.warnTotal += 1
        onChurn?.({ step: this.seq, window: CHURN_WINDOW, changes, threshold })
      }
    }
    return summary
  }

  recent(limit = 50): StepSummary[] {
    const n = Math.max(1, Math.min(this.items.length, Math.floor(limit)))
    return this.items.slice(-n).map((s) => ({ ...s }))
  }

  stats(): StepStats {
    let windowChanges = 0
    for (const f of this.flags) windowChanges += f
    return {
      recorded: this.seq,
      changes: this.changeTotal,
      churnWarnings: this.warnTotal,
      buffered: this.items.length,
      max: Math.max(1, Math.min(10_000, Math.floor(this.maxSize()))),
      threshold: Math.max(1, Math.floor(this.threshold())),
      windowChanges,
    }
  }
}
