import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'
import type { HostToolDef } from '../src/pool/pool.js'

const CAPS: HostCapabilities = {
  restrict: true,
  guard: true,
  preExecute: true,
  toolsChange: true,
  preStep: true,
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
  { name: 'readFile', description: 'Read a text file from the workspace', parameters: {} },
  { name: 'listFiles', description: 'List files in a directory', parameters: {} },
  { name: 'writeFile', description: 'Write content to a file', parameters: {} },
  { name: 'deleteFile', description: 'Delete a file permanently', parameters: {} },
]

const tmpDirs: string[] = []

interface ScopeAgent extends AgentLike {
  sessionId: string
  session: { id: string; header: { cwd: string } }
  ctx: { tools: ToolsScopeFace }
  guards: Array<(e: { name?: string; agent?: unknown }) => unknown>
  denyHistory: string[][]
  setAll(names: string[]): void
}

/**
 * Simulates a DSH agent scope:
 * - `restrict({deny})` hides inherited names;
 * - `scopeOnly` is registered by the host on the agent's own layer (or an
 *   excluded include registry), so it stays visible even when denied.
 */
function makeScopeAgent(id: string): ScopeAgent {
  const initial = ['gateway_tools', 'readFile', 'listFiles', 'writeFile', 'deleteFile', 'scopeOnly']
  let names = [...initial]
  let deny = new Set<string>()
  const guards: Array<(e: { name?: string; agent?: unknown }) => unknown> = []
  const denyHistory: string[][] = []
  const tools: ToolsScopeFace = {
    restrict: (filter) => {
      deny = new Set(filter.deny ?? [])
      denyHistory.push([...deny])
      return () => {
        deny = new Set()
      }
    },
    guard: (g) => {
      guards.push(g as (e: { name?: string; agent?: unknown }) => unknown)
      return () => {}
    },
    on: () => () => {},
    getAll: () => names.filter((n) => n === 'scopeOnly' || !deny.has(n)),
    register: () => () => {},
  }
  return {
    sessionId: id,
    session: { id, header: { cwd: 'C:\\Proj\\P' } },
    ctx: { tools },
    guards,
    denyHistory,
    setAll(next: string[]) {
      names = [...next]
    },
  }
}

function setup(config: Record<string, unknown> = {}): {
  core: GatewayCore
  agent: ScopeAgent
  home: string
} {
  const home = mkdtempSync(join(tmpdir(), 'tg-v121-'))
  tmpDirs.push(home)
  const core = new GatewayCore({
    config: { workspace: { enabled: false }, admissionPolicy: 'legacy-cap', ...config },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    capabilities: CAPS,
    toolsSource: () => DEFS,
    now: () => 1_700_000_000_000,
  })
  core.refreshPoolFromTools()
  core.setInternalTools(['gateway_tools'])
  return { core, agent: makeScopeAgent('A'), home }
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
})

describe('v1.21 first-step priming and host-exempt scope tools', () => {
  it('applies a base-only restriction synchronously on agent/created before any pre-step', () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)

    expect(agent.denyHistory).toHaveLength(1)
    const deny = agent.denyHistory[0]!
    expect(deny).toContain('writeFile')
    expect(deny).toContain('deleteFile')
    expect(deny).not.toContain('gateway_tools')
    expect(deny).not.toContain('readFile')
    // host-exempt own/include tool survives restrict and is allowed by the guard
    expect(deny).toContain('scopeOnly')
    const guard = agent.guards[0]!
    expect(guard({ name: 'scopeOnly', agent })).toBeUndefined()
    // a restricted hidden pool tool is still blocked with an explicit verdict
    const blocked = guard({ name: 'writeFile', agent }) as {
      reason?: string
      info?: { code?: string }
    }
    expect(blocked).toBeTruthy()
    expect(blocked.info?.code).toBe('NOT_ACTIVE')
  })

  it('keeps pass-through unmanaged scope tools visible instead of adding them to deny', () => {
    const { core, agent } = setup({ unmanagedPolicy: 'pass-through' })
    core.onAgentCreated(agent)
    expect(agent.denyHistory).toHaveLength(0)

    const entry = (core as unknown as { sessions: { ensure(k: string): unknown } }).sessions.ensure(
      'A',
    )
    const computed = (
      core as unknown as {
        computeVisible(entry: unknown, view: null): { visible: Set<string>; allNames: string[] }
      }
    ).computeVisible(entry, null)
    expect(computed.allNames).toContain('scopeOnly')
    expect(computed.visible.has('scopeOnly')).toBe(true)
  })

  it('keeps deny membership through pool shrink and skips duplicate restrict application', () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    expect(agent.denyHistory).toHaveLength(1)
    const internals = core as unknown as {
      sessions: { ensure(k: string): unknown }
      toolsSource: () => HostToolDef[]
      applyVisibility(entry: unknown, agent: AgentLike, view: null): boolean
    }
    const entry = internals.sessions.ensure('A')
    // First re-application with identical policy must not call host restrict again.
    expect(internals.applyVisibility(entry, agent, null)).toBe(true)
    expect(agent.denyHistory).toHaveLength(1)
    // Pool loses writeFile/deleteFile temporarily: seenHostNames keeps them denied (no visible gap).
    internals.toolsSource = () => DEFS.slice(0, 3)
    core.refreshPoolFromTools()
    expect(internals.applyVisibility(entry, agent, null)).toBe(true)
    expect(agent.denyHistory).toHaveLength(1)
    expect(agent.denyHistory[0]).toContain('writeFile')
    expect(agent.denyHistory[0]).toContain('deleteFile')
  })

  it('ignores host-exempt tool churn in the universe key but reacts to new non-exempt tools', () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    const internals = core as unknown as {
      sessions: { ensure(k: string): { runtime: { hostExemptNames: Set<string> } } }
      hostUniverseKey(agent: AgentLike, exempt?: ReadonlySet<string>): string
    }
    const rt = internals.sessions.ensure('A').runtime
    const baseKey = internals.hostUniverseKey(agent, rt.hostExemptNames)
    // Simulate the host retiring its own-layer tool asynchronously: the key stays stable.
    agent.setAll(['gateway_tools', 'readFile', 'listFiles', 'writeFile', 'deleteFile'])
    expect(internals.hostUniverseKey(agent, rt.hostExemptNames)).toBe(baseKey)
    // A new restrictable scope tool must change the key so visibility is reapplied.
    agent.setAll([
      'gateway_tools',
      'readFile',
      'listFiles',
      'writeFile',
      'deleteFile',
      'lateScopeTool',
    ])
    expect(internals.hostUniverseKey(agent, rt.hostExemptNames)).not.toBe(baseKey)
  })

  it('does not treat host-exempt or never-observed names as E-03 apply mismatches', () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    const internals = core as unknown as {
      sessions: { ensure(k: string): { runtime: Record<string, unknown> } }
      hostUniverseKey(agent: AgentLike): string
      verifyAppliedSet(agent: AgentLike, entry: unknown): void
      adapterDegraded: boolean
    }
    const entry = internals.sessions.ensure('A')
    entry.runtime.verifyPending = {
      expected: ['gateway_tools', 'readFile', 'neverExposedTool'],
      hidden: ['writeFile', 'scopeOnly'],
    }
    internals.verifyAppliedSet(agent, entry)
    expect(internals.adapterDegraded).toBe(false)
    expect(entry.runtime.mismatchRetries).toBe(0)
  })
})
