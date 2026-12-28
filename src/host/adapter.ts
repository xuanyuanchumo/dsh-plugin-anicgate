import type { AdapterMode, BlockCode } from '../contracts.js'

/** 宿主事件订阅面（Cordis `ctx.on` 或旧版 `tools.on` 的结构化最小类型）。 */
export type EventSubscribe = (
  event: string,
  listener: (...args: never[]) => unknown,
) => (() => void) | void

/** 宿主 ToolErrorInfo 的结构化最小面（dsh-tools 0.3+：`name` 与 `code` 均为必填）。 */
export interface HostErrorInfo {
  name: string
  code: string
  reason?: string
}

/** 宿主 ToolGuard 的结构化拒绝（dsh-tools 0.3+ 支持 `{ reason, info }`）。 */
export interface HostGuardDenial {
  reason: string
  info?: HostErrorInfo
}

/** 宿主 tools 服务的结构化最小面（按能力探测，不硬依赖具体版本类型）。 */
export interface ToolsScopeFace {
  restrict?: (filter: { allow?: readonly string[]; deny?: readonly string[] }) => () => void
  guard?: (
    guard: (execution: { name?: string; agent?: unknown }) => string | HostGuardDenial | undefined,
  ) => () => void
  on?: EventSubscribe
  getAll?: (scope?: unknown) => readonly unknown[]
  /** 0.2 宿主的旧可见性读取接口（0.3.0-rc.2 起移除，仅能力探测用）。 */
  schemas?: (scope?: unknown) => readonly unknown[]
  register?: (tool: unknown) => (() => void) | void
}

export interface HostCapabilities {
  restrict: boolean
  guard: boolean
  preExecute: boolean
  toolsChange: boolean
  preStep: boolean
  getAll: boolean
  schemas: boolean
  rootRead: boolean
  deferLoading: boolean
  tokenCounter: boolean
  webServer: boolean
  workingDirectory: boolean
  /** v1.17：agentPresets.list + acquireScope 可用（用于枚举预设作用域工具）。 */
  agentPresets?: boolean
  /** v1.17：workspaceRegistry.list 可用（用于读取同步宿主工作区）。 */
  workspaceRegistry?: boolean
}

export interface PreToolVerdict {
  allow: boolean
  reason?: string
  code?: BlockCode
}

export interface HookHandlers {
  /** 调用不可见工具（guard/pre-execute 兜底）→ 阻断并反馈；返回原因。 */
  onHiddenCall: (name: string, agent?: unknown) => PreToolVerdict
  /** 放行分支：记录使用统计（仅 pre-execute）。 */
  onVisibleCall: (name: string, agent?: unknown) => void
  /** v1.42：回调内部异常观测（绝不向宿主抛出）。 */
  onError?: (scope: 'guard' | 'pre-execute', err: unknown) => void
}

export interface RestrictResult {
  ok: boolean
  dispose: (() => void) | null
  mode: AdapterMode
  hiddenCount?: number
  reason?: string
}

const NON_DENIABLE = new Set(['run_code'])

/** v1.21：计算与 adapter 一致的 deny 列表（去重、排除不可 deny 的保留名），供幂等比较复用。 */
export function buildDenyList(visible: ReadonlySet<string>, allNames: readonly string[]): string[] {
  const deny: string[] = []
  const seen = new Set<string>()
  for (const name of allNames) {
    if (seen.has(name)) continue
    seen.add(name)
    if (!visible.has(name) && !NON_DENIABLE.has(name)) deny.push(name)
  }
  return deny
}

/** 网关隐藏调用拒绝的结构化错误名（ToolErrorInfo.name；code 为 BlockCode）。 */
export const HIDDEN_TOOL_ERROR_NAME = 'GatewayHiddenToolError'

export function hiddenToolDenial(verdict: PreToolVerdict): HostGuardDenial {
  return {
    reason: verdict.reason ?? 'Tool is not visible in the current gateway scope.',
    info: { name: HIDDEN_TOOL_ERROR_NAME, code: verdict.code ?? 'NOT_VISIBLE' },
  }
}

function internalHookDenial(scope: 'guard' | 'pre-execute'): HostGuardDenial {
  return {
    reason: `Gateway ${scope} check failed.`,
    info: { name: HIDDEN_TOOL_ERROR_NAME, code: 'INTERNAL_ERROR' },
  }
}

/**
 * DSH 宿主适配层（能力探测 + 四层兜底）：
 * L1 `restrict({deny})` 可见性裁剪（继承工具；deny 对未提供名安全、不会像 allow 那样抛错）
 * L2 `guard` 单调拒绝（guard 不可绕过、无 allow 结果）
 * L3 `tools/pre-execute` 兜底拦截 + 反馈
 * L4 `observe-only` 仅计数
 */
export class HostAdapter {
  applyRestriction(
    scopeTools: ToolsScopeFace | undefined,
    visible: ReadonlySet<string>,
    allNames: readonly string[],
  ): RestrictResult {
    if (!scopeTools || typeof scopeTools.restrict !== 'function') {
      return { ok: false, dispose: null, mode: 'observe-only', reason: 'restrict-unavailable' }
    }
    const deny = buildDenyList(visible, allNames)
    if (deny.length === 0)
      return { ok: true, dispose: null, mode: 'scope-restrict', hiddenCount: 0 }
    try {
      const disposer = scopeTools.restrict({ deny })
      return {
        ok: true,
        dispose: typeof disposer === 'function' ? disposer : null,
        mode: 'scope-restrict',
        hiddenCount: deny.length,
      }
    } catch (err) {
      return {
        ok: false,
        dispose: null,
        mode: 'observe-only',
        reason: (err as Error)?.message ?? 'restrict-failed',
      }
    }
  }

  /**
   * 安装 guard + pre-execute 兜底；返回幂等清理函数。
   * guard 仅做单调拒绝；pre-execute 负责放行计数与结构化拒绝（deny + info）。
   */
  installHooks(
    scopeTools: ToolsScopeFace | undefined,
    handlers: HookHandlers,
    opts: {
      guardEnabled: boolean
      hostOn?: EventSubscribe
      /** v1.42：核心已统一挂载全局 pre-execute 时关闭每会话重复订阅。 */
      listenPreExecute?: boolean
      /** v1.42：回调异常时按配置 fail-closed 返回结构化拒绝（默认 fail-open 放行）。 */
      failClosedOnError?: boolean
    },
  ): Array<() => void> {
    const disposers: Array<() => void> = []
    if (!scopeTools) return disposers
    const failClosed = opts.failClosedOnError === true
    const reportError = (scope: 'guard' | 'pre-execute', err: unknown): void => {
      try {
        handlers.onError?.(scope, err)
      } catch {
        // 观测回调自身异常也绝不外抛
      }
    }
    if (opts.guardEnabled && typeof scopeTools.guard === 'function') {
      try {
        const d = scopeTools.guard((exec) => {
          const name = typeof exec?.name === 'string' ? exec.name : ''
          if (!name) return undefined
          try {
            const verdict = handlers.onHiddenCall(name, exec.agent)
            return verdict.allow ? undefined : hiddenToolDenial(verdict)
          } catch (err) {
            reportError('guard', err)
            return failClosed ? internalHookDenial('guard') : undefined
          }
        })
        if (typeof d === 'function') disposers.push(d)
      } catch {
        // guard 注册失败不影响 pre-execute 兜底
      }
    }
    if (opts.listenPreExecute === false) return disposers
    // 0.3 宿主把 `tools/pre-execute` 暴露为 Cordis 事件（ctx.on），旧版才挂在 tools.on 上
    const subscribe: EventSubscribe | undefined =
      opts.hostOn ??
      (typeof scopeTools.on === 'function'
        ? (event, listener) => scopeTools.on?.(event, listener)
        : undefined)
    if (subscribe) {
      try {
        const listener = async (exec: unknown, next: unknown): Promise<unknown> => {
          const e = exec as { name?: string; agent?: unknown }
          const name = typeof e?.name === 'string' ? e.name : ''
          if (name) {
            let denied: HostGuardDenial | null = null
            try {
              const verdict = handlers.onHiddenCall(name, e.agent)
              if (!verdict.allow) denied = hiddenToolDenial(verdict)
              else handlers.onVisibleCall(name, e.agent)
            } catch (err) {
              reportError('pre-execute', err)
              if (failClosed) denied = internalHookDenial('pre-execute')
            }
            if (denied) return { kind: 'deny', ...denied }
          }
          return typeof next === 'function'
            ? await (next as () => Promise<unknown>)()
            : { kind: 'allow' }
        }
        const d = subscribe('tools/pre-execute', listener as (...args: never[]) => unknown)
        if (typeof d === 'function') disposers.push(d)
      } catch {
        // pre-execute 注册失败：依赖 guard / restrict 层
      }
    }
    return disposers
  }
}

function hasMethod(obj: unknown, key: string): boolean {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    typeof (obj as Record<string, unknown>)[key] === 'function'
  )
}

/** 宿主能力探测（非侵入；缺失的宿主服务一律降级为 false）。 */
export function detectCapabilities(ctx: {
  tools?: ToolsScopeFace
  on?: unknown
  get?: (name: string, strict?: boolean) => unknown
}): HostCapabilities {
  const tools =
    ctx.tools ??
    (typeof ctx.get === 'function'
      ? (ctx.get('tools', false) as ToolsScopeFace | undefined)
      : undefined)
  const get = typeof ctx.get === 'function' ? ctx.get.bind(ctx) : undefined
  const webServer = get ? get('webServer', false) : undefined
  const wd = get ? get('workingDirectory', false) : undefined
  const roots = get ? get('roots', false) : undefined
  const presets = get ? get('agentPresets', false) : undefined
  const workspaceRegistry = get ? get('workspaceRegistry', false) : undefined
  const canOn = typeof ctx.on === 'function'
  return {
    restrict: hasMethod(tools, 'restrict'),
    guard: hasMethod(tools, 'guard'),
    preExecute: hasMethod(tools, 'on') || canOn,
    toolsChange: canOn,
    preStep: canOn,
    getAll: hasMethod(tools, 'getAll'),
    schemas: hasMethod(tools, 'schemas'),
    rootRead: hasMethod(roots, 'get') || hasMethod(roots, 'read'),
    deferLoading: false,
    tokenCounter: false,
    webServer: hasMethod(webServer, 'register'),
    workingDirectory: typeof wd === 'object' && wd !== null,
    agentPresets: hasMethod(presets, 'list') && hasMethod(presets, 'acquireScope'),
    workspaceRegistry: hasMethod(workspaceRegistry, 'list'),
  }
}
