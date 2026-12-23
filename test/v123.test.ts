import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizeConfig } from '../src/config.js'
import { PoolRegistry, type HostToolDef } from '../src/pool/pool.js'
import { decideStep } from '../src/policy/decide.js'
import { createSessionState } from '../src/session/session.js'
import {
  collectHostToolDefs,
  resolveAgentPresetId,
  resolveAgentPresets,
  type AgentPresetsFace,
} from '../src/host/tool-scopes.js'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'
import type { StepContext } from '../src/model/types.js'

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
  { name: 'gateway_tools', description: 'Discover and activate tools', parameters: {} },
  { name: 'run_code', description: 'Run code with programmatic tool bindings', parameters: {} },
  { name: 'team_task_list', description: 'List team tasks', parameters: {} },
  { name: 'readFile', description: 'Read a text file from the workspace', parameters: {} },
  { name: 'listAgents', description: 'List available agents in the team', parameters: {} },
  { name: 'webSearch', description: 'Search the web for pages', parameters: {} },
  { name: 'writeFile', description: 'Write content to a file', parameters: {} },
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
  home: string
  presetRef: { id: string | null }
}

function setup(
  config: Record<string, unknown> = {},
  opts: {
    defs?: HostToolDef[]
    visible?: string[]
    presetId?: string | null
    presetTools?: Record<string, string[]>
    rootTools?: string[]
  } = {},
): Setup {
  const home = mkdtempSync(join(tmpdir(), 'tg-v123-'))
  tmpDirs.push(home)
  const presetRef = { id: opts.presetId === undefined ? 'minimal' : opts.presetId }
  const core = new GatewayCore({
    config: { workspace: { enabled: false }, admissionPolicy: 'legacy-cap', ...config },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    capabilities: CAPS,
    toolsSource: () => opts.defs ?? DEFS,
    now: () => 1_700_000_000_000,
    resolvePresetId: () => presetRef.id,
  })
  core.refreshPoolFromTools()
  core.setInternalTools(['gateway_tools'])
  if (opts.presetTools || opts.rootTools)
    core.setHostPresetTools(opts.presetTools ?? {}, opts.rootTools ?? [])
  const agent = makeAgent('A', opts.visible ?? ['gateway_tools', 'readFile', 'listAgents'])
  return { core, agent, home, presetRef }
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
      /* ignore */
    }
  }
})

describe('v1.23 preset scope closure', () => {
  it('enforces preset universe across active reconciliation, feedback queue and keyword auto-unlock', () => {
    const cfg = normalizeConfig({
      admissionPolicy: 'legacy-cap',
      unmanagedPolicy: 'progressive',
      workspace: { enabled: false },
      dynamicBudgetEnabled: false,
    }).config
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild(DEFS)
    const state = createSessionState('A', 1000)
    state.activeSet = new Set(['writeFile', 'readFile'])
    state.feedbackQueue = ['listAgents']
    const ctx: StepContext = {
      stepKey: 's1',
      messages: ['使用 writeFile 并调用 listAgents 写入文件'],
      workspaceFacts: [],
      now: 1000,
      ptc: false,
      workspaceView: null,
      presetUniverse: new Set(['readFile', 'webSearch']),
    }
    const d = decideStep({ state, pool: pool.current(), texts: ctx.messages, cfg, ctx })
    expect(d.nextState.activeSet?.has('writeFile')).toBe(false)
    expect(d.nextState.activeSet?.has('listAgents')).toBe(false)
    expect(d.reasons.some((r) => r.type === 'preset_reconcile' && r.tool === 'writeFile')).toBe(
      true,
    )
    expect(
      d.blocked.some((b) => b.name === 'listAgents' && b.code === 'PRESET_SCOPE_BLOCKED'),
    ).toBe(true)
    expect(d.candidates.some((c) => c.name === 'writeFile' || c.name === 'listAgents')).toBe(false)
    expect(d.nextState.feedbackQueue).toEqual([])
  })

  it('treats run_code-only PTC projection as bypass even when root tools are present', async () => {
    const { core, agent } = setup(
      {},
      {
        presetId: 'ptc',
        visible: ['gateway_tools', 'run_code', 'team_task_list'],
        presetTools: { ptc: ['run_code'] },
        rootTools: ['team_task_list'],
      },
    )
    core.onAgentCreated(agent)
    expect(agent.deny).toHaveLength(0)
    await core.onPreStep(agent, msg('', 'p1'))
    const s = core.status('A').session!
    expect(s.presetId).toBe('ptc')
    expect(s.ptcBypass).toBe(true)
    expect(s.baseSet).toEqual([])
    expect(s.activeSet).toContain('run_code')
    expect(s.budgetTools).toBe(0)
    // 程序内绑定的原生工具不应被网关 guard 拦截；restrict 从未施加
    expect(agent.deny).toHaveLength(0)
    expect(agent.guards.at(-1)!({ name: 'readFile', agent })).toBeUndefined()
    const act = core.handleGatewayTools('A', { action: 'activate', tools: ['readFile'] })
    expect(act.ok).toBe(false)
    expect(act.error?.code).toBe('PTC_BYPASS')
    const hiddenSearch = core.handleGatewayTools('A', { action: 'search', query: 'web' })
    expect(hiddenSearch.items?.some((i) => i.name === 'webSearch')).toBe(false)
    const visibleSearch = core.handleGatewayTools('A', { action: 'search', query: 'run_code' })
    expect(visibleSearch.items?.some((i) => i.name === 'run_code')).toBe(true)
    expect(core.poolEntries('A').every((e) => !e.baseCandidate)).toBe(true)
    expect(core.metrics.snapshot()['preset_ptc_bypass_total']).toBe(1)
  })

  it('leaves PTC bypass on pre-step preset switch and resets promoted state on preset change', async () => {
    const { core, agent, presetRef } = setup(
      { promoteAfterCalls: 2 },
      {
        presetId: 'ptc',
        visible: ['gateway_tools', 'run_code', 'team_task_list'],
        presetTools: { ptc: ['run_code'], minimal: ['readFile', 'listAgents'] },
        rootTools: ['team_task_list'],
      },
    )
    core.onAgentCreated(agent)
    // 首步前切换到 minimal：宿主组合作用域更新为预设工具，网关应撤销直通并重新预置 restrict
    presetRef.id = 'minimal'
    agent.setVisible(['gateway_tools', 'readFile', 'listAgents'])
    core.onAgentPresetSelected('A', 'minimal')
    await core.onPreStep(agent, msg('', 'p2'))
    const s = core.status('A').session!
    expect(s.presetId).toBe('minimal')
    expect(s.ptcBypass).toBeUndefined()
    expect(s.activeSet).toContain('readFile')
    expect(agent.deny.length).toBeGreaterThan(0)
    expect(agent.deny.at(-1)).not.toContain('readFile')
  })

  it('clears promoted tools and call counters when the preset is confirmed before first step', async () => {
    const { core, agent, presetRef } = setup(
      { promoteAfterCalls: 2 },
      {
        presetId: 'minimal',
        visible: ['gateway_tools', 'readFile', 'listAgents', 'webSearch'],
        presetTools: { minimal: ['readFile', 'listAgents'], standard: ['webSearch'] },
      },
    )
    core.onAgentCreated(agent)
    core.handleGatewayTools('A', { action: 'activate', tools: ['listAgents'] })
    const listener = agent.preExecute.at(-1)!
    await listener({ name: 'listAgents', agent }, () => ({ kind: 'allow' }))
    await listener({ name: 'listAgents', agent }, () => ({ kind: 'allow' }))
    expect(core.status('A').session!.promotedTools).toEqual(['listAgents'])
    expect(agent.guards.at(-1)!({ name: 'listAgents', agent })).toBeUndefined()

    presetRef.id = 'standard'
    agent.setVisible(['gateway_tools', 'webSearch'])
    core.onAgentPresetSelected('A', 'standard')
    await core.onPreStep(agent, msg('', 'p1'))
    const s = core.status('A').session!
    expect(s.presetId).toBe('standard')
    expect(s.promotedTools).toEqual([])
    expect(s.baseSet).not.toContain('listAgents')
    // 作用域外工具即使被提及也不会被自动解锁
    await core.onPreStep(agent, msg('使用 listAgents', 'p2'))
    expect(core.status('A').session!.activeSet).not.toContain('listAgents')
  })
})

describe('v1.23 host preset discovery robustness', () => {
  it('accepts id-only agentPresets face and resolves composedPreset without scope collection', () => {
    const face: AgentPresetsFace = { composedPreset: () => 'minimal' }
    const resolved = resolveAgentPresets({ agentPresets: face })
    expect(resolved).toBe(face)
    expect(resolveAgentPresetId(resolved, { ctx: {} })).toBe('minimal')
  })

  it('collects preset scopes with symbol keys, validates ids, caps scopes and disposes leases', async () => {
    const scopeKey = Symbol('preset-scope')
    const disposed: string[] = []
    const tools: ToolsScopeFace = {
      getAll: (scope?: unknown) => {
        if (scope === scopeKey) return [{ name: 'run_code', description: 'code', parameters: {} }]
        return [{ name: 'gateway_tools', description: 'root', parameters: {} }]
      },
      restrict: () => () => {},
      guard: () => () => {},
      on: () => () => {},
      register: () => () => {},
    }
    const presets: AgentPresetsFace = {
      list: async () => [{ id: 'ptc' }, { id: 'bad id!' }, { id: 'broken', broken: 'x' }],
      acquireScope: async (id) => ({
        key: scopeKey,
        [Symbol.asyncDispose]: async () => {
          disposed.push(id ?? '')
        },
      }),
    }
    const res = await collectHostToolDefs({ tools, agentPresets: presets })
    expect(res.presetTools).toEqual({ ptc: ['run_code'] })
    expect(res.rootTools).toEqual(['gateway_tools'])
    expect(res.presetCount).toBe(1)
    expect(disposed).toEqual(['ptc'])
    expect(res.failedScopes).toBe(0)
    expect(res.defs.map((d) => d.name).sort()).toEqual(['gateway_tools', 'run_code'])
  })
})
