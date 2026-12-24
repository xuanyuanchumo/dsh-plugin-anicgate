/**
 * v1.30：gateway_tools 命令域（从 gateway/core.ts 的 runGatewayTools 拆分）。
 * 负责参数校验与 search/list/status/activate/deactivate 五个动作的编排；
 * 会话/视图/可见集/发现/手动解锁重算/指标审计由 `GatewayToolsCommandHost` 注入，模块不直接依赖 GatewayCore。
 * 失败以值返回（不抛出）；严格校验参数键；激活遵守 manual/denied/scope/suspended/预算约束。
 */
import type {
  GatewayToolActivationItem,
  GatewayToolSearchItem,
  GatewayToolsResult,
} from '../contracts.js'
import type { Config } from '../config.js'
import { isOpenAdmission } from '../config.js'
import type { PoolSnapshot } from '../model/types.js'
import type { SessionEntry } from '../session/session.js'
import { computeEffectiveBudget } from '../policy/budget.js'
import { isGovernedUnmanaged, isManualOnly } from '../pool/derive.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'
import { dedupe } from '../util/text.js'
import type { WorkspaceView } from '../workspace/types.js'

export interface DiscoveryOutcome {
  resultKind: 'ok' | 'partial' | 'refused'
  requested: number
  changed: number
  tools: string[]
  viewIndex?: string
}

export interface GatewayToolsCommandHost {
  cfg: Config
  pool: PoolSnapshot
  sessionOf(agentId: string | undefined): SessionEntry | undefined
  viewOf(agentId: string): WorkspaceView | null
  visible(entry: SessionEntry, view: WorkspaceView | null): ReadonlySet<string>
  isInSessionUniverse(entry: SessionEntry, name: string): boolean
  search(
    entry: SessionEntry | undefined,
    query: string,
    limit: number,
  ): { items: GatewayToolSearchItem[]; matched: number }
  list(
    entry: SessionEntry | undefined,
    limit: number,
  ): { items: GatewayToolSearchItem[]; total: number }
  reapplyAfterManual(entry: SessionEntry): void
  onDiscovery(kind: 'activate' | 'deactivate', entry: SessionEntry, outcome: DiscoveryOutcome): void
}

/** v1.30：gateway_tools 命令执行（语义与 v1.29 完全一致）。 */
export function runGatewayToolsCommand(
  host: GatewayToolsCommandHost,
  agentId: string | undefined,
  rawArgs: unknown,
): GatewayToolsResult {
  const { cfg, pool } = host
  const invalid = (message: string): GatewayToolsResult => ({
    ok: false,
    action: 'invalid',
    error: { code: 'INVALID_ARGS', message },
  })
  if (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))
    return invalid('arguments must be an object')
  const args = rawArgs as Record<string, unknown>
  const allowedKeys = new Set(['action', 'query', 'tools', 'limit'])
  for (const key of Object.keys(args)) {
    if (!allowedKeys.has(key)) return invalid(`unknown argument: ${key}`)
  }
  const action = args.action
  if (
    typeof action !== 'string' ||
    !['search', 'activate', 'deactivate', 'list', 'status'].includes(action)
  )
    return invalid('action must be one of search, activate, deactivate, list, status')
  const entry = host.sessionOf(agentId)
  if (entry?.runtime.ptcBypass && action === 'activate') {
    return {
      ok: false,
      action: 'activate',
      error: {
        code: 'PTC_BYPASS',
        message:
          'PTC projection session is passed through by the host; activation is not required.',
      },
    }
  }

  const parseLimit = (raw: unknown, fallback: number, max: number): number | null => {
    if (raw === undefined) return fallback
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 1) return null
    return Math.min(max, Math.floor(raw))
  }

  if (action === 'search') {
    if (typeof args.query !== 'string' || args.query.trim().length === 0 || args.query.length > 240)
      return invalid('query must be a non-empty string up to 240 characters')
    if (args.tools !== undefined) return invalid('tools is not allowed for search')
    const limit = parseLimit(args.limit, 8, 20)
    if (limit === null) return invalid('limit must be a positive number')
    const { items, matched } = host.search(entry, args.query, limit)
    return {
      ok: true,
      action,
      policy: cfg.unmanagedPolicy,
      items,
      total: matched,
      ...(matched > items.length ? { truncated: true } : {}),
      note:
        matched === 0
          ? 'No matching tools. Try a shorter or more general query, or action=list.'
          : 'Use action=activate with tools=[names] to make selected tools visible.',
    }
  }

  if (action === 'list') {
    if (args.query !== undefined) return invalid('query is not allowed for list')
    if (args.tools !== undefined) return invalid('tools is not allowed for list')
    const limit = parseLimit(args.limit, 20, 50)
    if (limit === null) return invalid('limit must be a positive number')
    const { items, total } = host.list(entry, limit)
    return {
      ok: true,
      action,
      policy: cfg.unmanagedPolicy,
      items,
      total,
      ...(total > items.length ? { truncated: true } : {}),
    }
  }

  if (action === 'status') {
    if (args.query !== undefined || args.tools !== undefined || args.limit !== undefined)
      return invalid('status accepts no additional arguments')
    const entryView = entry ? host.viewOf(entry.agentId) : null
    const visible = entry ? host.visible(entry, entryView) : new Set<string>()
    const discoverableTotal = entry
      ? pool.all.filter(
          (rec) =>
            rec.registered &&
            !pool.internalNames.includes(rec.name) &&
            host.isInSessionUniverse(entry, rec.name),
        ).length
      : pool.all.filter((rec) => rec.registered && !pool.internalNames.includes(rec.name)).length
    const hostExemptNames = entry
      ? [...entry.runtime.hostExemptNames].filter((n) => !visible.has(n))
      : []
    const modelVisibleCount = new Set([...visible, ...hostExemptNames]).size
    return {
      ok: true,
      action,
      policy: cfg.unmanagedPolicy,
      total: discoverableTotal,
      activeCount: entry ? entry.state.activeSet.size : 0,
      visibleCount: visible.size,
      modelVisibleCount,
      hostExemptVisibleCount: hostExemptNames.length,
      note: 'gateway_tools can search, activate and deactivate host tools on demand.',
    }
  }

  const openAdmission = isOpenAdmission(cfg)
  const validateTools = (): string[] | GatewayToolsResult => {
    if (args.query !== undefined || args.limit !== undefined)
      return invalid(`${action} only accepts action and tools`)
    if (!Array.isArray(args.tools) || args.tools.length < 1)
      return invalid('tools must be a non-empty array of tool names')
    const names: string[] = []
    const seen = new Set<string>()
    for (const item of args.tools) {
      if (typeof item !== 'string' || !TOOL_NAME_RE.test(item))
        return invalid(`each tool name must match ${TOOL_NAME_RE.source}`)
      if (!seen.has(item)) {
        seen.add(item)
        names.push(item)
      }
    }
    return names
  }

  // activate / deactivate
  const parsedNames = validateTools()
  if (!Array.isArray(parsedNames)) return parsedNames
  const names = parsedNames
  if (!entry) {
    return {
      ok: false,
      action,
      policy: cfg.unmanagedPolicy,
      error: {
        code: 'SESSION_UNAVAILABLE',
        message: 'No active gateway session for this agent.',
      },
    }
  }
  const view = host.viewOf(entry.agentId)
  const custom = view !== null && view.mode === 'custom'
  const state = entry.state
  if (action === 'deactivate') {
    const results: GatewayToolActivationItem[] = []
    const deactivatedTools: string[] = []
    for (const rawName of dedupe(names)) {
      let rec = pool.byName.get(rawName)
      if (!rec || !rec.registered) {
        const lower = rawName.toLowerCase()
        const matches = pool.all.filter((r) => r.registered && r.name.toLowerCase() === lower)
        if (matches.length === 1) rec = matches[0]
      }
      const name = rec?.name ?? rawName
      const fail = (code: GatewayToolActivationItem['code'], ok = false): void => {
        results.push({ name, ok, code })
      }
      if (
        pool.internalNames.includes(name) ||
        name === 'gateway_tools' ||
        name === 'gateway_status'
      ) {
        fail('INTERNAL_PROTECTED')
        continue
      }
      if ((!rec || !rec.registered) && !state.activeSet.has(name) && !state.suspended.has(name)) {
        fail('NOT_REGISTERED')
        continue
      }
      const wasActive = state.activeSet.has(name) || state.suspended.has(name)
      if (!wasActive) {
        fail('ALREADY_INACTIVE', true)
        continue
      }
      state.activeSet.delete(name)
      state.suspended.delete(name)
      state.promotedTools.delete(name)
      state.baseSet = state.baseSet.filter((n) => n !== name)
      state.feedbackQueue = state.feedbackQueue.filter((n) => n !== name)
      state.manualActivated?.delete(name)
      state.feedbackActivated?.delete(name)
      if (!state.deactivated) state.deactivated = new Set()
      state.deactivated.add(name)
      deactivatedTools.push(name)
      results.push({ name, ok: true, code: 'DEACTIVATED' })
    }
    if (deactivatedTools.length > 0) host.reapplyAfterManual(entry)
    const resultKind =
      deactivatedTools.length === results.length
        ? 'ok'
        : deactivatedTools.length > 0
          ? 'partial'
          : 'refused'
    host.onDiscovery('deactivate', entry, {
      resultKind,
      requested: results.length,
      changed: deactivatedTools.length,
      tools: deactivatedTools,
      viewIndex: view?.index ?? undefined,
    })
    return {
      ok: true,
      action,
      policy: cfg.unmanagedPolicy,
      results,
      activeCount: state.activeSet.size,
      note:
        deactivatedTools.length > 0
          ? 'Deactivated tools stay out of this session until explicitly activated again.'
          : 'No tools were deactivated; see per-tool codes.',
    }
  }
  const visible = host.visible(entry, view)
  const results: GatewayToolActivationItem[] = []
  const activated: string[] = []
  const legacyBudget =
    !openAdmission &&
    state.steps > 0 &&
    state.effectiveToolBudget > 0 &&
    state.effectiveTokenBudget > 0
      ? { tools: state.effectiveToolBudget, tokens: state.effectiveTokenBudget }
      : !openAdmission
        ? computeEffectiveBudget({ cfg, pool, baseSet: state.baseSet, ptc: false })
        : null
  let tokensNow =
    legacyBudget === null
      ? 0
      : [...state.activeSet].reduce((sum, n) => sum + (pool.byName.get(n)?.tokens ?? 0), 0)
  for (const rawName of dedupe(names)) {
    let rec = pool.byName.get(rawName)
    if (!rec || !rec.registered) {
      const lower = rawName.toLowerCase()
      const matches = pool.all.filter((r) => r.registered && r.name.toLowerCase() === lower)
      if (matches.length === 1) rec = matches[0]
    }
    const name = rec?.name ?? rawName
    const fail = (code: GatewayToolActivationItem['code'], ok = false): void => {
      results.push({ name, ok, code })
    }
    if (!rec || !rec.registered) {
      fail('NOT_REGISTERED')
      continue
    }
    if (rec.availability !== null && !rec.availability.available) {
      fail('UNAVAILABLE')
      continue
    }
    if (state.denied.has(rec.name)) {
      fail('USER_DENIED')
      continue
    }
    if (custom && view && view.denied.has(rec.name)) {
      fail('WORKSPACE_DENIED')
      continue
    }
    if (custom && view && !view.allowed.has(rec.name)) {
      fail('WORKSPACE_SCOPE_BLOCKED')
      continue
    }
    if (visible.has(rec.name) || pool.internalNames.includes(rec.name)) {
      fail('ALREADY_ACTIVE', true)
      continue
    }
    if (!host.isInSessionUniverse(entry, rec.name)) {
      fail('PRESET_SCOPE_BLOCKED')
      continue
    }
    if (state.suspended.has(rec.name)) {
      fail('SUSPENDED')
      continue
    }
    if (!isGovernedUnmanaged(rec, cfg)) {
      fail('UNMANAGED')
      continue
    }
    if (isManualOnly(rec, cfg)) {
      fail('MANUAL_ONLY')
      continue
    }
    if (legacyBudget !== null) {
      if (state.activeSet.size >= legacyBudget.tools) {
        fail('BLOCKED_BY_MAX_ACTIVE')
        continue
      }
      if (tokensNow + (rec.tokens ?? 0) > legacyBudget.tokens) {
        fail('BLOCKED_BY_TOKEN_BUDGET')
        continue
      }
    }
    state.activeSet.add(rec.name)
    state.suspended.delete(rec.name)
    state.deactivated?.delete(rec.name)
    state.manualActivated?.add(rec.name)
    state.feedbackActivated?.delete(rec.name)
    state.feedbackQueue = state.feedbackQueue.filter((n) => n !== rec!.name)
    tokensNow += rec.tokens ?? 0
    activated.push(rec.name)
    results.push({ name: rec.name, ok: true, code: 'ACTIVATED' })
  }
  if (results.length > 0) {
    if (activated.length > 0) host.reapplyAfterManual(entry)
    const resultKind =
      activated.length === results.length ? 'ok' : activated.length > 0 ? 'partial' : 'refused'
    host.onDiscovery('activate', entry, {
      resultKind,
      requested: results.length,
      changed: activated.length,
      tools: activated,
      viewIndex: view?.index ?? undefined,
    })
  }
  return {
    ok: true,
    action,
    policy: cfg.unmanagedPolicy,
    results,
    activeCount: state.activeSet.size,
    note:
      activated.length > 0
        ? 'Activated tools become visible on the next model step.'
        : 'No tools were activated; see per-tool codes.',
  }
}
