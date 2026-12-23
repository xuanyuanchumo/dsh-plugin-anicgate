import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_CONFIG, normalizeConfig } from '../src/config.js'
import { PoolRegistry, type HostToolDef } from '../src/pool/pool.js'
import { resolveBase } from '../src/policy/base.js'
import { computeEffectiveBudget } from '../src/policy/budget.js'
import { resolveAgentPresetId, type AgentPresetsFace } from '../src/host/tool-scopes.js'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'

const CAPS: HostCapabilities = {
  restrict: true,
  guard: true,
  preExecute: true,
  toolsChange: true,
  preStep: false,
  getAll: true,
  schemas: false,
  rootRead: false,
  deferLoading: false,
  tokenCounter: false,
  webServer: false,
  workingDirectory: false,
}

const DEFS: HostToolDef[] = [
  {
    name: 'gateway_tools',
    description: 'Discover and activate additional host tools on demand.',
    parameters: {},
  },
  { name: 'run_code', description: 'Run code with programmatic tool bindings', parameters: {} },
  { name: 'readFile', description: 'Read a text file from the workspace', parameters: {} },
  { name: 'listFiles', description: 'List files in a directory', parameters: {} },
  { name: 'webSearch', description: 'Search the web for pages about a topic', parameters: {} },
  { name: 'webFetch', description: 'Fetch a web page over HTTP', parameters: {} },
  { name: 'listAgents', description: 'List available agents in the team', parameters: {} },
  { name: 'writeFile', description: 'Write content to a file', parameters: {} },
  { name: 'deleteFile', description: 'Delete a file permanently', parameters: {} },
]

const tmpDirs: string[] = []

interface TestAgent extends AgentLike {
  sessionId: string
  session: { id: string; header: { cwd: string } }
  ctx: { tools: ToolsScopeFace }
  deny: string[][]
  guards: Array<(e: { name?: string; agent?: unknown }) => unknown>
  preExecute: Array<(exec: unknown, next?: unknown) => Promise<unknown>>
  setVisible: (names: string[]) => void
  visible: () => string[]
}

function makeAgent(id: string, initialVisible: string[]): TestAgent {
  const deny: string[][] = []
  const guards: Array<(e: { name?: string; agent?: unknown }) => unknown> = []
  const preExecute: Array<(exec: unknown, next?: unknown) => Promise<unknown>> = []
  let visible = [...initialVisible]
  const tools: ToolsScopeFace = {
    restrict: (filter) => {
      deny.push([...(filter.deny ?? [])])
      const saved = [...visible]
      const banned = new Set(filter.deny ?? [])
      visible = visible.filter((n) => !banned.has(n))
      return () => {
        visible = saved
      }
    },
    guard: (g) => {
      guards.push(g as (e: { name?: string; agent?: unknown }) => unknown)
      return () => {}
    },
    on: (event, listener) => {
      if (event === 'tools/pre-execute')
        preExecute.push(listener as (exec: unknown, next?: unknown) => Promise<unknown>)
      return () => {}
    },
    getAll: () =>
      visible.map((name) => ({
        name,
        description: `visible ${name}`,
        parameters: {},
      })) as unknown[],
    register: () => () => {},
  }
  return {
    sessionId: id,
    session: { id, header: { cwd: 'C:\\Proj\\P' } },
    ctx: { tools },
    deny,
    guards,
    preExecute,
    setVisible: (names) => {
      visible = [...names]
    },
    visible: () => [...visible],
  }
}

interface Setup {
  core: GatewayCore
  agent: TestAgent
  current: HostToolDef[]
  home: string
}

function setup(
  config: Record<string, unknown> = {},
  opts: { defs?: HostToolDef[]; visible?: string[]; presetId?: string | null } = {},
): Setup {
  const home = mkdtempSync(join(tmpdir(), 'tg-v122-'))
  tmpDirs.push(home)
  const current = [...(opts.defs ?? DEFS)]
  const presetId = opts.presetId === undefined ? 'minimal' : opts.presetId
  const core = new GatewayCore({
    config: { workspace: { enabled: false }, admissionPolicy: 'legacy-cap', ...config },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    capabilities: CAPS,
    toolsSource: () => current,
    now: () => 1_700_000_000_000,
    resolvePresetId: () => presetId,
  })
  core.refreshPoolFromTools()
  core.setInternalTools(['gateway_tools'])
  const agent = makeAgent('A', opts.visible ?? ['gateway_tools', 'readFile', 'listAgents'])
  return { core, agent, current, home }
}

const msg = (text: string, stepKey: string) => ({
  stepKey,
  messages: [{ role: 'user', content: [{ type: 'text', text }] }],
})

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
})

describe('v1.22 config defaults and preset id resolution', () => {
  it('normalizes preset-aware, dynamic base and dynamic budget switches', () => {
    expect(DEFAULT_CONFIG.presetAwareEnabled).toBe(true)
    expect(DEFAULT_CONFIG.dynamicBaseEnabled).toBe(true)
    expect(DEFAULT_CONFIG.promoteAfterCalls).toBe(3)
    expect(DEFAULT_CONFIG.dynamicBudgetEnabled).toBe(true)
    expect(DEFAULT_CONFIG.dynamicBudgetReserveRatio).toBe(0.5)
    const ok = normalizeConfig({ promoteAfterCalls: 5, dynamicBudgetReserveRatio: 0.8 })
    expect(ok.errors).toEqual([])
    expect(ok.config.promoteAfterCalls).toBe(5)
    expect(ok.config.dynamicBudgetReserveRatio).toBe(0.8)
    const bad = normalizeConfig({ promoteAfterCalls: 1, dynamicBudgetReserveRatio: 3 })
    expect(bad.errors.some((e) => e.includes('promoteAfterCalls'))).toBe(true)
    expect(bad.errors.some((e) => e.includes('dynamicBudgetReserveRatio'))).toBe(true)
  })

  it('resolves preset id from composedPreset, presetForSession, then object fields', () => {
    const presets: AgentPresetsFace = {
      composedPreset: () => 'standard',
      presetForSession: () => 'minimal',
    }
    expect(resolveAgentPresetId(presets, { ctx: {}, session: {} })).toBe('standard')
    const fallback: AgentPresetsFace = {
      composedPreset: () => {
        throw new Error('not mounted')
      },
      presetForSession: () => 'chat',
    }
    expect(resolveAgentPresetId(fallback, { ctx: {}, session: {} })).toBe('chat')
    const noApi: AgentPresetsFace = {}
    expect(resolveAgentPresetId(noApi, { options: { agentPreset: 'ptc' } })).toBe('ptc')
    expect(resolveAgentPresetId(noApi, { options: { agentPreset: 'bad id!' } })).toBeNull()
  })
})

describe('v1.22 preset-aware base and dynamic budget models', () => {
  it('filters autoBase/explicit candidates to the session preset universe and falls back to safe web tools', () => {
    const cfg = normalizeConfig({ admissionPolicy: 'legacy-cap' }).config
    const pool = new PoolRegistry(cfg, { now: () => 1_700_000_000_000 })
    pool.rebuild(DEFS)
    pool.setInternalTools(['gateway_tools'])
    const snapshot = pool.current()
    const minimal = resolveBase(snapshot, cfg, {
      universe: new Set(['gateway_tools', 'readFile', 'listAgents']),
    })
    expect(minimal.baseSet).toContain('gateway_tools')
    expect(minimal.baseSet).toContain('readFile')
    expect(minimal.baseSet).not.toContain('listAgents')
    expect(minimal.baseSet).not.toContain('webSearch')

    const chat = resolveBase(snapshot, cfg, {
      universe: new Set(['gateway_tools', 'webSearch', 'webFetch']),
    })
    expect(chat.baseSet).toEqual(['gateway_tools', 'webSearch', 'webFetch'])

    const explicit = resolveBase(
      snapshot,
      { ...cfg, baseTools: ['readFile', 'writeFile'] },
      { universe: new Set(['gateway_tools', 'listAgents']) },
    )
    expect(explicit.baseSet).not.toContain('readFile')
    expect(explicit.baseSet).not.toContain('writeFile')
  })

  it('computes dynamic budgets from base set size/tokens with static caps and PTC relaxation', () => {
    const cfg = normalizeConfig({ admissionPolicy: 'legacy-cap' }).config
    const pool = new PoolRegistry(cfg, { now: () => 1_700_000_000_000 })
    pool.rebuild(DEFS)
    pool.setInternalTools(['gateway_tools'])
    const snapshot = pool.current()
    const baseSet = ['gateway_tools', 'readFile']
    const baseTokens = baseSet.reduce((s, n) => s + (snapshot.byName.get(n)?.tokens ?? 0), 0)
    const dyn = computeEffectiveBudget({ cfg, pool: snapshot, baseSet, ptc: false })
    expect(dyn.dynamic).toBe(true)
    expect(dyn.tools).toBe(6) // 2 base + max(4, ceil(2*0.5))
    expect(dyn.tokens).toBe(baseTokens + 1200)

    const off = computeEffectiveBudget({
      cfg: { ...cfg, dynamicBudgetEnabled: false },
      pool: snapshot,
      baseSet,
      ptc: false,
    })
    expect(off.tools).toBe(cfg.maxActiveTools)
    expect(off.tokens).toBe(cfg.maxActiveTokens)

    const ptc = computeEffectiveBudget({ cfg, pool: snapshot, baseSet, ptc: true })
    expect(ptc.relaxed).toBe(true)
    expect(ptc.tools).toBe(12)
    expect(ptc.tokens).toBe(Math.round(dyn.tokens * 1.5))
  })

  it('integrates preset universe, dynamic budget projection and PTC projection in core', async () => {
    const minimal = setup()
    minimal.core.onAgentCreated(minimal.agent)
    await minimal.core.onPreStep(minimal.agent, msg('', 's1'))
    const s = minimal.core.status('A').session!
    expect(s.presetId).toBe('minimal')
    expect(s.presetToolCount).toBe(2)
    expect(s.baseSet).toEqual(['gateway_tools', 'readFile'])
    expect(s.budgetTools).toBe(6)
    expect(s.budgetDynamic).toBe(true)
    expect(s.promotedTools).toEqual([])
    expect(minimal.agent.deny.at(-1) ?? []).not.toContain('readFile')

    // 不在预设作用域内的工具不应出现在发现结果/激活中
    const search = minimal.core.handleGatewayTools('A', { action: 'search', query: 'web' })
    expect(search.items?.some((i) => i.name === 'webSearch')).toBe(false)
    const blocked = minimal.core.handleGatewayTools('A', {
      action: 'activate',
      tools: ['webSearch'],
    })
    expect(blocked.results?.[0]).toEqual({
      name: 'webSearch',
      ok: false,
      code: 'PRESET_SCOPE_BLOCKED',
    })

    // v1.23：PTC 投影会话直通，不裁剪 run_code 也不注入全局自动基础集
    const ptc = setup({}, { visible: ['gateway_tools', 'run_code'], presetId: 'ptc' })
    ptc.core.onAgentCreated(ptc.agent)
    await ptc.core.onPreStep(ptc.agent, msg('', 'p1'))
    const ps = ptc.core.status('A').session!
    expect(ps.presetId).toBe('ptc')
    expect(ps.ptcBypass).toBe(true)
    expect(ps.baseSet).toEqual([])
    expect(ps.activeSet).toContain('run_code')
    expect(ps.presetToolCount).toBeUndefined()
  })
})

describe('v1.22 frequency-promoted dynamic base', () => {
  it('promotes a frequently called in-scope tool into baseSet after threshold and keeps it across steps', async () => {
    const { core, agent } = setup({ promoteAfterCalls: 2 })
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    const act = core.handleGatewayTools('A', { action: 'activate', tools: ['listAgents'] })
    expect(act.results?.[0]).toEqual({ name: 'listAgents', ok: true, code: 'ACTIVATED' })
    const listener = agent.preExecute.at(-1)
    expect(listener).toBeDefined()
    // 两次调用达到阈值 2 → 进入 promotedTools；下一步 baseSet 常驻
    await listener!({ name: 'listAgents', agent }, () => ({ kind: 'allow' }))
    expect(core.status('A').session!.promotedTools).toEqual([])
    await listener!({ name: 'listAgents', agent }, () => ({ kind: 'allow' }))
    expect(core.status('A').session!.promotedTools).toEqual(['listAgents'])
    expect(core.metrics.snapshot()['dynamic_base_promoted_total']).toBe(1)
    await core.onPreStep(agent, msg('', 's2'))
    const s = core.status('A').session!
    expect(s.baseSet).toContain('listAgents')
    expect(s.activeSet).toContain('listAgents')
    expect(s.budgetTools).toBe(7) // 3 base tools + max(4, ceil(3*0.5))
  })

  it('does not promote when dynamic promotion is disabled or tool is out of preset scope', async () => {
    const { core, agent } = setup({ dynamicBaseEnabled: false })
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    core.handleGatewayTools('A', { action: 'activate', tools: ['listAgents'] })
    const listener = agent.preExecute.at(-1)!
    for (let i = 0; i < 4; i += 1)
      await listener({ name: 'listAgents', agent }, () => ({ kind: 'allow' }))
    expect(core.status('A').session!.promotedTools).toEqual([])
    expect(core.metrics.snapshot()['dynamic_base_promoted_total'] ?? 0).toBe(0)
  })

  it('merges refreshed preset scope map into the session universe without dropping preset tools', async () => {
    const { core, agent } = setup({}, { visible: ['gateway_tools', 'readFile'] })
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    expect(core.status('A').session!.presetToolCount).toBe(1)
    core.setHostPresetTools({ minimal: ['readFile', 'listAgents'] })
    await core.onPreStep(agent, msg('', 's2'))
    expect(core.status('A').session!.presetToolCount).toBe(2)
    const act = core.handleGatewayTools('A', { action: 'activate', tools: ['listAgents'] })
    expect(act.results?.[0]).toEqual({ name: 'listAgents', ok: true, code: 'ACTIVATED' })
  })
})
