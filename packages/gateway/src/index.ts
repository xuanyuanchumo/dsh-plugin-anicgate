import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { GatewayCore, type AgentLike, type GatewayCoreOptions } from './gateway/core.js'
import { DEFAULT_CONFIG, type Config as GatewayConfig } from './config.js'
import { detectCapabilities, type ToolsScopeFace } from './host/adapter.js'
import type { HostToolDef } from './pool/pool.js'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export * from './contracts.js'
export { GatewayCore, extractMessageText, agentKeyOf, deriveStepKey } from './gateway/core.js'
export { normalizeConfig, DEFAULT_CONFIG, DEFAULT_SYNONYMS, exportConfig } from './config.js'
export type { Config as GatewayConfig } from './config.js'
export { PoolRegistry, validateManifest, validateAvailability, buildKeywords } from './pool/pool.js'
export type { HostToolDef, PoolOptions } from './pool/pool.js'
export { decideStep, applyDecision } from './policy/decide.js'
export { resolveBase } from './policy/base.js'
export { scoreCandidates, normalizeText, extractExplicitNames, termHit } from './policy/keywords.js'
export { canonicalize } from './util/canonical.js'
export { sha256Hex } from './cache/sha256.js'
export { estimateTokens, defDigest, fingerprint, estimateToolTokens } from './cache/fingerprint.js'
export {
  canonicalizeWorkspacePath,
  makeWorkspaceKey,
  parseWorkspaceKey,
  parentCanonical,
} from './workspace/path.js'
export {
  composeWorkspaceView,
  projectPreview,
  projectSummary,
  projectDetail,
  validatePatch,
  applyWorkspacePatch,
  isProfileTooLarge,
  isTightening,
  clearViewCache,
  inScope,
  sortProfilesByIndex,
} from './workspace/view.js'
export { WorkspaceManager } from './workspace/manager.js'
export {
  WorkspaceUsageTracker,
  eligibilityForAutoPull,
  nextSuppress,
  hashKey,
  sessionHash,
  dayKey,
} from './workspace/usage.js'
export {
  loadWorkspaceStore,
  persistWorkspaceStore,
  resolveStoreDir,
  defaultBaseDir,
  profileChecksum,
  isValidProfile,
  STORE_FILE,
  BACKUP_FILE,
  USAGE_FILE,
} from './workspace/store.js'
export { HostAdapter, detectCapabilities } from './host/adapter.js'
export { AuditLog } from './metrics/audit.js'
export { Metrics } from './metrics/metrics.js'
export { SessionStore, createSessionState, createRuntime } from './session/session.js'
export type { AgentLike, GatewayCoreOptions } from './gateway/core.js'

/** Cordis 插件名。 */
export const name = 'dsh-tool-gateway'

/** 宿主 tools 是硬依赖；webServer / workingDirectory 由能力探测决定。 */
export const inject = ['tools'] as const

/** 插件配置 Schema（字段与 04 §4 对齐；未列出的深层对象（synonyms/toolKeywords）使用 Schema.any 透传，由 normalizeConfig 严格校验）。 */
export const Config: Schema<Record<string, unknown>> = Schema.object({
  enabled: Schema.boolean().default(true).description('是否启用工具网关'),
  mode: Schema.string()
    .default('scope-restrict')
    .description('scope-restrict | dispatch-proxy | observe-only'),
  failMode: Schema.string().default('open').description('异常降级：open 透传 / closed 拒绝'),
  unmanagedPolicy: Schema.string().default('pass-through').description('未纳管工具策略'),
  maxPoolTools: Schema.number().default(500),
  baseTools: Schema.array(Schema.string()).default([]),
  maxBaseTools: Schema.number().default(24),
  allowEmptyBase: Schema.boolean().default(true),
  maxActiveTools: Schema.number().default(60),
  maxActiveTokens: Schema.number().default(12000),
  maxUnlockPerStep: Schema.number().default(3),
  tokenWarnRatio: Schema.number().default(0.8),
  filterEnabled: Schema.boolean().default(true),
  filterMode: Schema.string().default('rules+keywords'),
  autoUnlock: Schema.boolean().default(true),
  autoUnlockThreshold: Schema.number().default(0.75),
  unlockCooldownSteps: Schema.number().default(2),
  synonyms: Schema.any().description('标签同义词表'),
  toolKeywords: Schema.any().description('按工具名追加关键词'),
  guardEnabled: Schema.boolean().default(true),
  fallbackGuard: Schema.string().default('pre-execute'),
  ptcPolicy: Schema.string().default('relax'),
  debounceMs: Schema.number().default(200),
  maxSessions: Schema.number().default(64),
  audit: Schema.any().description('审计配置 { retentionDays, maxEntries, logToHost }'),
  metrics: Schema.any().description('指标配置 { stepBufferSize, churnWarnPer20Steps }'),
  statusToolEnabled: Schema.boolean().default(false),
  workspace: Schema.any().description('工作空间策略配置'),
})

interface GatewayHostContext {
  tools?: ToolsScopeFace
  on?: (event: string, listener: (...args: never[]) => unknown) => (() => void) | void
  get?: (name: string, strict?: boolean) => unknown
  effect?: (fn: () => (() => void) | void, label?: string) => unknown
  provide?: (name: string, value: unknown) => (() => void) | void
  [key: string]: unknown
}

function readToolDefs(tools: ToolsScopeFace | undefined): HostToolDef[] {
  if (!tools || typeof tools.getAll !== 'function') return []
  const list = tools.getAll()
  if (!Array.isArray(list)) return []
  const defs: HostToolDef[] = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const t = item as Record<string, unknown>
    if (typeof t.name !== 'string') continue
    const def: HostToolDef = { name: t.name, parameters: t.parameters ?? {} }
    if (typeof t.description === 'string') def.description = t.description
    if (Array.isArray(t.tags)) def.tags = t.tags.filter((x): x is string => typeof x === 'string')
    if (typeof t.pluginId === 'string') def.pluginId = t.pluginId
    defs.push(def)
  }
  return defs
}

function extractAgent(payload: unknown): AgentLike | null {
  if (typeof payload !== 'object' || payload === null) return null
  const p = payload as Record<string, unknown>
  const candidate = (p.agent ?? p) as AgentLike
  if (typeof candidate !== 'object' || candidate === null) return null
  if (candidate.ctx || candidate.session || candidate.sessionId || candidate.id) return candidate
  return null
}

function readHostVersion(): string {
  try {
    const here = dirname(fileURLToPath(import.meta.url))
    const manifest = JSON.parse(readFileSync(join(here, '..', 'dsh-plugin.json'), 'utf8')) as {
      'x-host-compat'?: { verified?: string[] }
    }
    const verified = manifest['x-host-compat']?.verified
    return Array.isArray(verified) && typeof verified[0] === 'string' ? verified[0] : 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * Cordis 插件入口：装配事件监听（agent/pre-step / agent/created / agent/disposed / tools/change）
 * 并提供 `toolGateway` 服务。所有宿主能力缺失都按能力探测降级，不假设宿主版本上界。
 */
export function apply(ctx: Context, rawConfig: unknown): void {
  const host = ctx as unknown as GatewayHostContext
  const tools =
    host.tools ??
    (typeof host.get === 'function'
      ? (host.get('tools', false) as ToolsScopeFace | undefined)
      : undefined)
  const capabilities = detectCapabilities({ tools, on: host.on, get: host.get })
  const cfg = {
    ...DEFAULT_CONFIG,
    ...(typeof rawConfig === 'object' && rawConfig !== null
      ? (rawConfig as Partial<GatewayConfig>)
      : {}),
  }
  let debounce: ReturnType<typeof setTimeout> | null = null
  const opts: GatewayCoreOptions = {
    config: rawConfig ?? cfg,
    capabilities,
    toolsSource: () => readToolDefs(tools),
    hostVersion: readHostVersion(),
    hostOn: typeof host.on === 'function' ? host.on.bind(ctx) : undefined,
    onAudit: (event) => {
      try {
        // 宿主日志出口可选：仅在宿主提供 logger 时使用
        const log = (ctx as unknown as { logger?: { info?: (msg: string) => void } }).logger
        if (log?.info && event.kind !== 'active_set_changed')
          log.info(`[dsh-tool-gateway] ${event.kind}${event.tool ? ` ${event.tool}` : ''}`)
      } catch {
        // 日志失败忽略
      }
    },
  }
  const core = new GatewayCore(opts)

  const setup = (): (() => void) => {
    const disposers: Array<() => void> = []
    try {
      core.refreshPoolFromTools()
    } catch {
      // 池初始化失败不阻塞加载：事件到达时会重试
    }
    if (typeof host.on === 'function') {
      const on = host.on.bind(host)
      const onSafe = (event: string, listener: (...args: never[]) => unknown): void => {
        try {
          const d = on(event, listener)
          if (typeof d === 'function') disposers.push(d)
        } catch {
          // 某些宿主事件集合不同：逐个容错
        }
      }
      onSafe('tools/change', (() => {
        if (debounce) clearTimeout(debounce)
        const wait = Math.max(50, core.config().debounceMs)
        debounce = setTimeout(() => {
          debounce = null
          try {
            core.refreshPoolFromTools()
            core.metrics.inc('tools_change_rebuilt_total')
          } catch {
            core.metrics.inc('pool_rebuild_failed_total')
          }
        }, wait)
        if (typeof (debounce as { unref?: () => void }).unref === 'function')
          (debounce as unknown as { unref: () => void }).unref()
      }) as never)
      onSafe('agent/created', ((payload: unknown) => {
        const agent = extractAgent(payload)
        if (agent) core.onAgentCreated(agent)
      }) as never)
      onSafe('agent/disposed', ((payload: unknown) => {
        const agent = extractAgent(payload)
        if (agent)
          void core.onAgentDisposed(agent).catch(() => core.metrics.inc('dispose_error_total'))
      }) as never)
      onSafe('agent/pre-step', (async (
        payload: unknown,
        next: () => Promise<{ kind?: string } | undefined>,
      ) => {
        const decision = await next()
        if (decision && decision.kind === 'reject') return decision
        const agent = extractAgent(payload)
        if (agent) {
          try {
            await core.onPreStep(
              agent,
              (typeof payload === 'object' && payload !== null ? payload : {}) as Record<
                string,
                unknown
              >,
            )
          } catch (err) {
            core.metrics.inc('pre_step_error_total')
            if (core.config().failMode === 'closed') throw err
          }
        }
        return decision
      }) as never)
    }
    // 提供服务（Cordis 4：ctx.provide(name, value)）
    try {
      if (typeof host.provide === 'function') {
        const d = host.provide('toolGateway', core)
        if (typeof d === 'function') disposers.push(d)
      }
    } catch {
      // 服务名冲突：不阻塞策略运行
    }
    // 可选状态工具（默认关闭）
    if (core.config().statusToolEnabled && tools && typeof tools.register === 'function') {
      try {
        const register = tools.register.bind(tools)
        const d = register({
          name: 'gateway_status',
          description:
            'Inspect dsh-tool-gateway status for the current session (active tools, workspace, candidates).',
          parameters: { type: 'object', properties: {}, additionalProperties: false },
          // dsh-tools 0.3+：ToolDefinition 必须声明规范输出契约（schema 校验 + render 投影）
          output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args: unknown, value: unknown) => [
              { type: 'text', text: JSON.stringify(value ?? null).slice(0, 4000) },
            ],
          },
          execute: async () => core.status(),
        })
        if (typeof d === 'function') disposers.push(d)
      } catch {
        core.metrics.inc('status_tool_register_failed_total')
      }
    }
    return () => {
      if (debounce) clearTimeout(debounce)
      for (const d of disposers.reverse()) {
        try {
          d()
        } catch {
          // ignore
        }
      }
      core.dispose()
    }
  }

  if (typeof host.effect === 'function') {
    host.effect(setup, 'dsh-tool-gateway')
  } else {
    setup()
  }
}

const plugin = { name, inject, Config, apply }
export default plugin
