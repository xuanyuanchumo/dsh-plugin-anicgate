import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { API_VERSION } from '../src/contracts.js'
import type { GatewayCore } from '../src/gateway/core.js'
import { extractAgent, registerHostEvents } from '../src/plugin-host.js'
import { isPrimaryRequest, summarizeRequest } from '../eval/probe-plugin/lib/request-summary.js'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
const lineCount = (rel: string): number => read(rel).split(/\r?\n/).length

function codeFiles(dir: string, out: string[] = []): string[] {
  const skip = new Set(['node_modules', 'lib', 'coverage', 'dist', '.tmp', '.git'])
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    if (skip.has(entry.name)) continue
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) codeFiles(rel, out)
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) out.push(rel)
  }
  return out
}

type Listener = (...args: never[]) => unknown

function setupHostEvents() {
  const listeners = new Map<string, Listener[]>()
  const disposers: Array<() => void> = []
  let disposed = 0
  const host = {
    on(event: string, listener: Listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        disposed += 1
      }
    },
  }
  const cfg = { debounceMs: 100, failMode: 'open' as 'open' | 'closed' }
  const metrics: Record<string, number> = {}
  const fns = {
    noteToolsChange: vi.fn(),
    refreshPoolFromTools: vi.fn(),
    onHostToolsChanged: vi.fn(),
    recordError: vi.fn(),
    onAgentPresetSelected: vi.fn(),
    onAgentCreated: vi.fn(),
    onAgentDisposed: vi.fn(async () => {}),
    onSessionEvent: vi.fn(),
    onPreStep: vi.fn(async () => {}),
    rememberAgent: vi.fn(() => true),
    scheduleCollect: vi.fn(),
    collectTools: vi.fn(async () => {}),
  }
  const inc = vi.fn((key: string) => {
    metrics[key] = (metrics[key] ?? 0) + 1
  })
  const core = {
    ...fns,
    config: () => cfg,
    metrics: { inc },
  } as unknown as GatewayCore
  const debounceRef: { current: ReturnType<typeof setTimeout> | null } = { current: null }
  const liveAgents = new Map<string, never>([['s1', {} as never]])
  registerHostEvents(
    {
      host,
      core,
      rememberAgent: fns.rememberAgent,
      scheduleCollect: fns.scheduleCollect,
      collectTools: fns.collectTools,
      debounceRef,
      liveAgents,
    },
    disposers,
  )
  const fire = (event: string, ...args: unknown[]): unknown => {
    const list = listeners.get(event) ?? []
    return (list[0] as ((...a: unknown[]) => unknown) | undefined)?.(...args)
  }
  return {
    listeners,
    disposers,
    get disposed() {
      return disposed
    },
    cfg,
    metrics,
    fns,
    debounceRef,
    liveAgents,
    fire,
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('v1.37 seventh-round repository split and script harness reuse', () => {
  it('keeps every source, test, script and probe code file at or below 500 lines', () => {
    const files = [
      ...codeFiles('src'),
      ...codeFiles('test'),
      ...codeFiles('scripts'),
      ...codeFiles('eval'),
    ]
    const over = files.filter((rel) => lineCount(rel) > 500)
    expect(files.length).toBeGreaterThan(100)
    expect(over).toEqual([])
  })

  it('splits large tests by scenario and shares fixtures under test/helpers', () => {
    for (const rel of [
      'test/helpers/workspace-fixture.ts',
      'test/helpers/bridge-fixture.ts',
      'test/helpers/core-fixture.ts',
      'test/helpers/v119-fixture.ts',
      'test/helpers/policy-fixture.ts',
      'test/helpers/v117-fixture.ts',
      'test/helpers/v124-fixture.ts',
      'test/helpers/v129-fixture.ts',
      'test/helpers/v120-fixture.ts',
      'test/helpers/entry-fixture.ts',
      'test/workspace-path-view.test.ts',
      'test/workspace-store-usage.test.ts',
      'test/workspace-manager-lifecycle.test.ts',
      'test/workspace-manager-hardening.test.ts',
      'test/workspace-observation.test.ts',
      'test/bridge-routes.test.ts',
      'test/bridge-security-config.test.ts',
      'test/bridge-workspace-mount.test.ts',
      'test/core-workspace-policy.test.ts',
      'test/core-hardening.test.ts',
      'test/core-reliability.test.ts',
      'test/v119-catalog.test.ts',
      'test/v119-ownership.test.ts',
      'test/v119-pool-meta.test.ts',
      'test/policy-base.test.ts',
      'test/policy-decide-core.test.ts',
      'test/policy-decide-adaptive.test.ts',
      'test/v117-audit-scopes.test.ts',
      'test/v117-workspace-pool-bridge.test.ts',
      'test/entry-surface.test.ts',
      'test/entry-tools.test.ts',
    ]) {
      expect(existsSync(join(ROOT, rel)), rel).toBe(true)
    }
    for (const rel of ['test/workspace.test.ts', 'test/bridge.test.ts', 'test/core.test.ts']) {
      expect(existsSync(join(ROOT, rel)), rel).toBe(false)
    }
    expect(lineCount('test/v129.test.ts')).toBeLessThanOrEqual(500)
    expect(lineCount('test/v120.test.ts')).toBeLessThanOrEqual(500)
    expect(lineCount('test/v124.test.ts')).toBeLessThanOrEqual(500)
  })

  it('reuses the shared host harness in sandbox and real-machine scripts', () => {
    const harness = read('scripts/lib/host-harness.mjs')
    expect(harness).toContain('export function resolveDsh')
    expect(harness).toContain('export function createHostHarness')
    const e2e = read('scripts/e2e-sandbox.mjs')
    const verify = read('scripts/verify-real.mjs')
    for (const script of [e2e, verify]) {
      expect(script).toContain("from './lib/host-harness.mjs'")
      expect(script).not.toContain('function resolveDsh(')
      expect(script).not.toContain('function waitForServer(')
      expect(script).not.toContain('function freePort(')
    }
    expect(e2e).toContain('launchServer(profile)')
    expect(verify).toContain("const EXPECTED_VERSION = '1.37.0'")
    expect(verify).toContain('harness.launchServer(profile, { announce: false })')
  })

  it('splits eval-ab metrics/runtime and probe request helpers along domain boundaries', () => {
    const metrics = read('scripts/lib/eval-ab-metrics.mjs')
    const runtime = read('scripts/lib/eval-ab-runtime.mjs')
    for (const symbol of ['extractMetrics', 'parseHostVersion', 'aggregate', 'writeOutputs']) {
      expect(metrics).toMatch(new RegExp(`export (?:async )?function ${symbol}`))
    }
    for (const symbol of ['parseArgs', 'runOne', 'createTokenizer', 'detectRealisticPlugins']) {
      expect(runtime).toContain(`export ${symbol === 'runOne' ? 'async ' : ''}function ${symbol}`)
    }
    expect(read('scripts/eval-ab.mjs')).toContain("from './lib/eval-ab-metrics.mjs'")
    expect(read('scripts/eval-ab.mjs')).toContain("from './lib/eval-ab-runtime.mjs'")
    const probe = read('eval/probe-plugin/index.js')
    expect(probe).toContain("from './lib/request-summary.js'")
    expect(probe).not.toContain('function summarizeRequest(')
    expect(read('eval/probe-plugin/lib/request-summary.js')).toContain(
      'export function summarizeRequest',
    )
  })

  it('extracts primary request summaries deterministically in the probe helper', () => {
    const toolA = { name: 'anic_eval_echo', description: 'echo', parameters: {} }
    const toolB = { name: 'other', description: 'other', parameters: {} }
    const base = {
      system: 'sys',
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'system prompt' }] },
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      ],
    }
    const first = summarizeRequest({ ...base, tools: [toolB, toolA] })
    const second = summarizeRequest({ ...base, tools: [toolA, toolB] })
    expect(first.toolNames).toEqual(['anic_eval_echo', 'other'])
    expect(first.hasEcho).toBe(true)
    expect(first.toolsFingerprint).toBe(second.toolsFingerprint)
    expect(first.toolTokensHeuristic).toBeGreaterThan(0)
    expect(isPrimaryRequest(base)).toBe(true)
    expect(isPrimaryRequest({ ...base, purpose: 'title' })).toBe(false)
    expect(isPrimaryRequest({ messages: [{ role: 'user' }] })).toBe(false)
  })

  it('registers and disposes every host event bridge safely', () => {
    const h = setupHostEvents()
    expect([...h.listeners.keys()].sort()).toEqual([
      'agent-preset/selected',
      'agent/created',
      'agent/disposed',
      'agent/pre-step',
      'plugin-manager/changed',
      'session/event',
      'tools/change',
    ])
    expect(h.disposers).toHaveLength(7)
    for (const dispose of h.disposers) dispose()
    expect(h.disposed).toBe(7)
    const empty: Array<() => void> = []
    registerHostEvents(
      {
        host: {},
        core: {} as GatewayCore,
        rememberAgent: vi.fn(() => true),
        scheduleCollect: vi.fn(),
        collectTools: vi.fn(async () => {}),
        debounceRef: { current: null },
        liveAgents: new Map(),
      },
      empty,
    )
    expect(empty).toEqual([])
    // 单个事件注册抛错不影响其他事件
    const partial: Array<() => void> = []
    const on = vi.fn((event: string) => {
      if (event === 'tools/change') throw new Error('unsupported')
      return () => {}
    })
    registerHostEvents(
      {
        host: { on } as never,
        core: { config: () => ({ debounceMs: 50, failMode: 'open' }) } as never,
        rememberAgent: vi.fn(() => true),
        scheduleCollect: vi.fn(),
        collectTools: vi.fn(async () => {}),
        debounceRef: { current: null },
        liveAgents: new Map(),
      },
      partial,
    )
    expect(on).toHaveBeenCalledTimes(7)
    expect(partial).toHaveLength(6)
  })

  it('debounces tools/change, rebuilds the pool and records failures', () => {
    vi.useFakeTimers()
    const h = setupHostEvents()
    h.fire('tools/change')
    expect(h.fns.noteToolsChange).toHaveBeenCalledTimes(1)
    expect(h.debounceRef.current).not.toBeNull()
    vi.advanceTimersByTime(100)
    expect(h.fns.refreshPoolFromTools).toHaveBeenCalledTimes(1)
    expect(h.fns.onHostToolsChanged).toHaveBeenCalledTimes(1)
    expect(h.fns.collectTools).toHaveBeenCalledTimes(1)
    expect(h.metrics.tools_change_rebuilt_total).toBe(1)

    h.fns.refreshPoolFromTools.mockImplementationOnce(() => {
      throw new Error('rebuild boom')
    })
    h.fire('tools/change')
    vi.advanceTimersByTime(100)
    expect(h.metrics.pool_rebuild_failed_total).toBe(1)
    expect(h.fns.recordError).toHaveBeenCalledWith('tools_change_rebuild', expect.any(Error))

    h.fns.noteToolsChange.mockImplementationOnce(() => {
      throw new Error('hook boom')
    })
    h.fire('tools/change')
    expect(h.metrics.tools_change_error_total).toBe(1)
    expect(h.fns.recordError).toHaveBeenCalledWith('tools_change_event', expect.any(Error))
  })

  it('handles preset, session and plugin-manager events with error containment', () => {
    const h = setupHostEvents()
    h.fire('plugin-manager/changed')
    expect(h.metrics.plugin_catalog_change_total).toBe(1)
    expect(h.fns.scheduleCollect).toHaveBeenCalledWith(0)

    h.fire('agent-preset/selected', 'sess-1', 'preset-1')
    expect(h.fns.onAgentPresetSelected).toHaveBeenCalledWith('sess-1', 'preset-1')
    h.fire('agent-preset/selected', 42, 'preset-1')
    expect(h.fns.onAgentPresetSelected).toHaveBeenCalledTimes(1)
    h.fns.onAgentPresetSelected.mockImplementationOnce(() => {
      throw new Error('preset boom')
    })
    h.fire('agent-preset/selected', 'sess-2', 'preset-2')
    expect(h.metrics.preset_selected_error_total).toBe(1)
    expect(h.fns.recordError).toHaveBeenCalledWith('preset_selected', expect.any(Error))

    h.fire('session/event', { id: 's1' }, { kind: 'workspace-root/change' })
    expect(h.fns.onSessionEvent).toHaveBeenCalledTimes(1)
    h.fns.onSessionEvent.mockImplementationOnce(() => {
      throw new Error('session boom')
    })
    h.fire('session/event', { id: 's2' }, {})
    expect(h.metrics.session_event_error_total).toBe(1)
    expect(h.fns.recordError).toHaveBeenCalledWith('session_event', expect.any(Error))
  })

  it('tracks created/disposed agents and removes disposed live agents', async () => {
    const h = setupHostEvents()
    const agent = { sessionId: 's1' }
    h.fire('agent/created', { agent })
    expect(h.fns.rememberAgent).toHaveBeenCalledWith(agent)
    expect(h.fns.onAgentCreated).toHaveBeenCalledWith(agent)
    expect(h.fns.scheduleCollect).toHaveBeenCalledWith(0)
    h.fire('agent/created', null)
    expect(h.fns.onAgentCreated).toHaveBeenCalledTimes(1)

    h.fns.onAgentCreated.mockImplementationOnce(() => {
      throw new Error('create boom')
    })
    h.fire('agent/created', { agent: { sessionId: 's2' } })
    expect(h.metrics.agent_created_error_total).toBe(1)
    expect(h.fns.recordError).toHaveBeenCalledWith('agent_created', expect.any(Error))

    h.fire('agent/disposed', { agent })
    expect(h.liveAgents.has('s1')).toBe(false)
    expect(h.fns.onAgentDisposed).toHaveBeenCalledWith(agent)
    h.fns.onAgentDisposed.mockRejectedValueOnce(new Error('dispose boom'))
    await h.fire('agent/disposed', { agent: { sessionId: 's3' } })
    await Promise.resolve()
    expect(h.metrics.dispose_error_total).toBe(1)
    expect(h.fns.recordError).toHaveBeenCalledWith('agent_disposed', expect.any(Error))
  })

  it('guards agent/pre-step decisions across reject, open and closed failure modes', async () => {
    const h = setupHostEvents()
    const agent = { sessionId: 's1' }
    const reject = { kind: 'reject' }
    await expect(h.fire('agent/pre-step', { agent }, async () => reject)).resolves.toBe(reject)
    expect(h.fns.onPreStep).not.toHaveBeenCalled()

    await h.fire('agent/pre-step', { agent }, async () => undefined)
    expect(h.fns.onPreStep).toHaveBeenCalledTimes(1)
    expect(h.fns.scheduleCollect).toHaveBeenCalledWith(0)

    h.fns.onPreStep.mockRejectedValueOnce(new Error('step boom'))
    await expect(
      h.fire('agent/pre-step', { agent }, async () => undefined),
    ).resolves.toBeUndefined()
    expect(h.metrics.pre_step_error_total).toBe(1)
    expect(h.fns.recordError).toHaveBeenCalledWith('pre_step', expect.any(Error), undefined)

    h.cfg.failMode = 'closed'
    h.fns.onPreStep.mockRejectedValueOnce(new Error('step closed'))
    await expect(h.fire('agent/pre-step', { agent }, async () => undefined)).rejects.toThrow(
      'step closed',
    )
    expect(h.fns.recordError).toHaveBeenLastCalledWith('pre_step', expect.any(Error), 'GW-E-501')
  })

  it('extracts agents from wrapped, direct and invalid payloads', () => {
    expect(extractAgent(null)).toBeNull()
    expect(extractAgent('agent')).toBeNull()
    expect(extractAgent({})).toBeNull()
    expect(extractAgent({ agent: { sessionId: 's1' } })).toEqual({ sessionId: 's1' })
    expect(extractAgent({ session: { id: 's2' } })).toMatchObject({ session: { id: 's2' } })
    expect(extractAgent({ foo: 1 })).toBeNull()
  })

  it('keeps version strings in sync for 1.37.0', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version: string }
    expect(pkg.version).toBe('1.37.0')
    expect(manifest.version).toBe('1.37.0')
    expect(API_VERSION).toBe('1.37.0')
    expect(read('src/contracts/diagnostics.ts')).toContain("API_VERSION = '1.37.0'")
    expect(read('src/gateway/core.ts')).toContain("const VERSION = '1.37.0'")
  })
})
