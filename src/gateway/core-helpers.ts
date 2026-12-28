/** v1.36：网关核心领域辅助（从 gateway/core.ts 拆分）：常量、选项/协议类型与纯文本/步键/超时工具。 */
import type { AuditEvent } from '../contracts.js'
import { type Config } from '../config.js'
import type { HostCapabilities, HostAdapter, ToolsScopeFace } from '../host/adapter.js'
import type { EventSubscribe } from '../host/adapter.js'
import type { HostWorkspaceSource } from '../host/workspace-source.js'
import { GatewayLogger, type LogSink } from '../shared/logger.js'
import { type HostToolDef } from '../pool/pool.js'
export const PROBE_BASE_MS = 60_000
export const PROBE_MAX_MS = 600_000
export const NON_DENIABLE = new Set(['run_code'])

export interface AgentLike {
  id?: string
  sessionId?: string
  session?: { id?: string; header?: { cwd?: string | null } }
  ctx?: { tools?: ToolsScopeFace; get?: (name: string, strict?: boolean) => unknown }
  options?: Record<string, unknown>
  [key: string]: unknown
}

/** v1.42：从宿主事件/执行载荷中提取真实 Agent（exec.agent、agent 或直接载荷）。 */
export function agentOfPayload(payload: unknown): AgentLike | null {
  if (typeof payload !== 'object' || payload === null) return null
  const p = payload as Record<string, unknown>
  const candidate = (p.agent ?? p) as Record<string, unknown>
  if (typeof candidate !== 'object' || candidate === null) return null
  if (candidate.ctx || candidate.session || candidate.sessionId || candidate.id)
    return candidate as AgentLike
  return null
}

export interface GatewayCoreOptions {
  config?: unknown
  now?: () => number
  env?: NodeJS.ProcessEnv
  homeDir?: string
  adapter?: HostAdapter
  toolsSource?: () => HostToolDef[]
  capabilities?: HostCapabilities
  onAudit?: (event: AuditEvent) => void
  /** 宿主事件订阅（Cordis ctx.on），用于挂载 `tools/pre-execute` 瀑布兜底。 */
  hostOn?: EventSubscribe
  /** 配置热更新回调（面板 PUT /config 后由桥调用）。 */
  applyConfig?: (next: Config) => void
  /** v1.16：跨官方 configEditor 热重载延续的初始配置修订号（默认 1，单测与单实例不变）。 */
  initialConfigRevision?: number
  /** v1.17：DSH 宿主工作区只读来源（workspaceRegistry.list）。 */
  hostWorkspaces?: HostWorkspaceSource
  /** v1.22：解析活跃 Agent 的 Agent Preset id（index.ts 注入 composedPreset/presetForSession）。 */
  resolvePresetId?: (agent: AgentLike) => string | null
  /** v1.25：本地状态持久化目录（缺省不启用持久化；index.ts 传入 <DSH_HOME>/tool-gateway 或配置目录）。 */
  stateDir?: string
  /** v1.26：dispose 总预算（默认 4000ms，低于宿主 10s 优雅退出窗口；超时后停止等待并继续/放行）。 */
  disposeBudgetMs?: number
  /** v1.27：宿主日志 sink（info/warn/error/debug 可选，缺失时仅内部环形缓冲可见）。 */
  logSink?: LogSink
  /** v1.27：外部注入的 GatewayLogger（测试或宿主复用同一 logger）。 */
  logger?: GatewayLogger
}

/** v1.26：在限定时间内等待 promise 收敛；超时返回 timeout，不抛错且清理定时器。 */
export function settleWithin(
  promise: Promise<unknown>,
  ms: number,
): Promise<'settled' | 'timeout'> {
  if (!(ms > 0)) return Promise.resolve('timeout')
  return new Promise((resolve) => {
    let done = false
    const timer = setTimeout(() => {
      if (done) return
      done = true
      resolve('timeout')
    }, ms)
    if (typeof (timer as { unref?: () => void }).unref === 'function')
      (timer as unknown as { unref: () => void }).unref()
    const finish = (): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve('settled')
    }
    promise.then(finish, finish)
  })
}

/** 纯 JSON 深拷贝：配置只读输出用（无 undefined / 无循环）。 */
export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function agentKeyOf(agent: AgentLike | undefined): string {
  const id = agent?.sessionId ?? agent?.session?.id ?? agent?.id ?? agent?.session?.header?.cwd
  return typeof id === 'string' && id.length > 0 ? id : 'unknown'
}

/** v1.13：从 session/event 的 session 对象提取稳定 id（session.id 为 branded string）。 */
export function sessionIdOf(session: unknown): string | null {
  if (typeof session === 'string' && session.length > 0) return session
  if (session && typeof session === 'object') {
    const id = (session as { id?: unknown }).id
    if (typeof id === 'string' && id.length > 0) return id
  }
  return null
}

/** 从宿主 pre-step 载荷提取幂等键：优先 stepKey，其次真实宿主的 turn:step。 */
export function deriveStepKey(payload?: Record<string, unknown>): string | null {
  if (!payload) return null
  if (typeof payload.stepKey === 'string' && payload.stepKey.length > 0)
    return payload.stepKey.slice(0, 64)
  const turn = payload.turn
  const step = payload.step
  const ok = (v: unknown): v is string | number =>
    (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string'
  if (ok(turn) && ok(step)) return `${String(turn)}:${String(step)}`.slice(0, 64)
  return null
}

/** 从 UserMessage 列表提取纯文本（只取文本块；忽略工具参数值）。 */
export function extractMessageText(messages: unknown): { texts: string[]; truncated: boolean } {
  const out: string[] = []
  let truncated = false
  const push = (s: string): void => {
    if (s.length === 0) return
    if (out.length >= 4 || out.join('').length > 6000) {
      truncated = true
      return
    }
    out.push(s.slice(0, 4000))
  }
  const textOf = (m: unknown): string => {
    if (typeof m === 'string') return m
    if (typeof m !== 'object' || m === null) return ''
    const rec = m as Record<string, unknown>
    const content = rec.content ?? rec.text ?? rec.value
    if (typeof content === 'string') return content
    if (Array.isArray(content)) {
      return content
        .map((b) => {
          if (typeof b === 'string') return b
          if (typeof b === 'object' && b !== null) {
            const br = b as Record<string, unknown>
            if (br.type === 'text' && typeof br.text === 'string') return br.text
            if (typeof br.text === 'string' && br.type === undefined) return br.text
          }
          return ''
        })
        .filter((s) => s.length > 0)
        .join('\n')
    }
    return ''
  }
  if (Array.isArray(messages)) {
    for (const m of messages) {
      if (out.length >= 4) {
        truncated = true
        break
      }
      const t = textOf(m).trim()
      if (t) push(t)
    }
  } else if (typeof messages === 'string') {
    push(messages.trim())
  }
  return { texts: out, truncated }
}

export const DEFAULT_CAPS: HostCapabilities = {
  restrict: false,
  guard: false,
  preExecute: false,
  toolsChange: false,
  preStep: false,
  getAll: false,
  schemas: false,
  rootRead: false,
  deferLoading: false,
  tokenCounter: false,
  webServer: false,
  workingDirectory: false,
}
