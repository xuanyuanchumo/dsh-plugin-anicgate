import type { SessionState } from '../model/types.js'
import type { WorkspaceView } from '../workspace/types.js'

export const UNINIT_KEY = '\u0000uninit'

export function createSessionState(agentId: string, now: number): SessionState {
  return {
    agentId,
    startedAt: now,
    baseSet: [],
    activeSet: new Set<string>(),
    suspended: new Set<string>(),
    denied: new Set<string>(),
    feedbackQueue: [],
    appliedNames: null,
    appliedFingerprint: null,
    cooldownRemaining: 0,
    cacheHitStreak: 0,
    fingerprintChanges: 0,
    steps: 0,
    lastStepKey: null,
    needBaseResolve: true,
    basePoolVersion: -1,
    overBudget: false,
    adapterMode: null,
    lastChange: null,
    workspaceKey: null,
    workspaceRevision: 0,
    pinnedSnapshot: [],
    workspaceOverBudget: false,
    promotedTools: new Set<string>(),
    deactivated: new Set<string>(),
    manualActivated: new Set<string>(),
    feedbackActivated: new Set<string>(),
    effectiveToolBudget: 0,
    effectiveTokenBudget: 0,
  }
}

export interface SessionRuntime {
  adapterDisposer: (() => void) | null
  adapterMode: string | null
  /** 当前是否已成功施加宿主级 restrict（即使 dispose 为 null 也表示无需 deny 全放行的“已施加”态）。 */
  restrictionActive: boolean
  /** v1.20：最近一次成功 restrict 时的宿主工具全集指纹；全集变化时立即重施约束，封堵新工具旁路。 */
  appliedUniverseKey: string | null
  /** v1.21：宿主在首次 restrict 前向该 Agent 暴露的可见工具名快照（用于 E-03 差异判定）。 */
  observedHostNames: Set<string> | null
  /** v1.21：施加 restrict 后仍可见的宿主作用域/自有工具（own 或 include 注册，不受 deny 约束）。 */
  hostExemptNames: Set<string>
  /** v1.21：本会话曾观测到的宿主/池工具名并集，避免池因 restrict 可见性抖动时 deny 名单丢失工具。 */
  seenHostNames: Set<string>
  /** v1.21：最近一次成功施加的 deny 列表排序键，用于跳过等价的重复 restrict（防止 tools/change 回环）。 */
  appliedDenyKey: string | null
  hookDisposers: Array<() => void>
  /** 最近一次 apply 的期望集合与待校验信息（下一步校验宿主可见集，E-03）。 */
  verifyPending: { expected: string[]; hidden: string[] } | null
  mismatchRetries: number
  /** 最近一次解析到的规范键（会话绑定）。 */
  boundKey: string | null
  boundIndex: string | null
  boundSource: 'workingDirectory' | 'sessionHeader' | 'none'
  /** 已冻结快照对应的 workspace revision（new-session 语义下的“当前有效版本”）。 */
  snapshotWorkspaceRevision: number
  snapshotFrozen: boolean
  /** v1.13：上次冻结时的基础视图与可用工具名，用于“收紧即时、放宽下个会话”合成有效视图。 */
  frozenView: WorkspaceView | null
  frozenAvailable: ReadonlySet<string> | null
  pendingReconcile: boolean
  /** v1.13：session/event(workspace-root/change) 已到达的提示位，下一步比对后消费。 */
  workspaceRootPending: boolean
  lastObservedCanonical: string | null
  /** v1.22：会话 Agent Preset id（由 composedPreset/presetForSession 解析，未知为 null）。 */
  presetId: string | null
  /** v1.22：首次 restrict 前该 Agent 真实可见的工具名（预设感知工作集锚点）；null 表示尚未捕获。 */
  presetScopeNames: Set<string> | null
  /** v1.22：预设作用域是否已捕获（区分“未知”与“已知但为空”）。 */
  universeKnown: boolean
  /** v1.23：PTC 投影会话（预设专属工具仅 run_code）直通模式：不施加 restrict/guard，避免误裁剪程序入口。 */
  ptcBypass: boolean
  /** v1.22：会话内工具调用次数表（用于频率晋升，容量受限）。 */
  callCounts: Map<string, number>
  /** v1.25：是否已尝试从持久化快照恢复（避免重复恢复覆盖新状态）。 */
  restoreChecked: boolean
  /** v1.25：本次运行是否由磁盘快照恢复（用于首步预置与状态诊断）。 */
  restoredFromDisk: boolean
}

export interface SessionEntry {
  agentId: string
  index: string
  state: SessionState
  runtime: SessionRuntime
  startedAt: number
  lastActivityAt: number
}

export function createRuntime(): SessionRuntime {
  return {
    adapterDisposer: null,
    adapterMode: null,
    restrictionActive: false,
    appliedUniverseKey: null,
    observedHostNames: null,
    hostExemptNames: new Set<string>(),
    seenHostNames: new Set<string>(),
    appliedDenyKey: null,
    hookDisposers: [],
    verifyPending: null,
    mismatchRetries: 0,
    boundKey: null,
    boundIndex: null,
    boundSource: 'none',
    snapshotWorkspaceRevision: 0,
    snapshotFrozen: false,
    frozenView: null,
    frozenAvailable: null,
    pendingReconcile: false,
    workspaceRootPending: false,
    lastObservedCanonical: null,
    presetId: null,
    presetScopeNames: null,
    universeKnown: false,
    ptcBypass: false,
    callCounts: new Map<string, number>(),
    restoreChecked: false,
    restoredFromDisk: false,
  }
}

/** 会话运行时存储：O(1) 查找、短索引（s1..sN）、容量上限 + LRU 淘汰。 */
export class SessionStore {
  private byAgent = new Map<string, SessionEntry>()
  private byIndexMap = new Map<string, SessionEntry>()
  private seq = 0

  constructor(
    private readonly opts: {
      maxSessions: () => number
      now: () => number
      onEvict?: (entry: SessionEntry) => void
    },
  ) {}

  ensure(agentId: string): SessionEntry {
    const existing = this.byAgent.get(agentId)
    if (existing) return existing
    while (this.byAgent.size >= this.opts.maxSessions()) {
      let oldest: SessionEntry | null = null
      for (const e of this.byAgent.values()) {
        if (!oldest || e.lastActivityAt < oldest.lastActivityAt) oldest = e
      }
      if (!oldest) break
      this.remove(oldest.agentId)
      this.opts.onEvict?.(oldest)
    }
    this.seq += 1
    const now = this.opts.now()
    const entry: SessionEntry = {
      agentId,
      index: `s${this.seq}`,
      state: createSessionState(agentId, now),
      runtime: createRuntime(),
      startedAt: now,
      lastActivityAt: now,
    }
    this.byAgent.set(agentId, entry)
    this.byIndexMap.set(entry.index, entry)
    return entry
  }

  get(agentId: string): SessionEntry | undefined {
    return this.byAgent.get(agentId)
  }

  byIndex(index: string): SessionEntry | undefined {
    return this.byIndexMap.get(index)
  }

  remove(agentId: string): SessionEntry | undefined {
    const entry = this.byAgent.get(agentId)
    if (!entry) return undefined
    this.byAgent.delete(agentId)
    this.byIndexMap.delete(entry.index)
    return entry
  }

  list(): SessionEntry[] {
    return [...this.byAgent.values()]
  }

  size(): number {
    return this.byAgent.size
  }

  touch(entry: SessionEntry): void {
    entry.lastActivityAt = this.opts.now()
  }

  /** 按规范键查找会话（工作空间策略收紧时对账用）。 */
  findByWorkspaceKey(key: string): SessionEntry[] {
    return this.list().filter((e) => e.state.workspaceKey === key || e.runtime.boundKey === key)
  }
}
