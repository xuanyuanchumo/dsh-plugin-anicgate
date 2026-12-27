import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore } from '../src/gateway/core.js'
import { createBridge, API_BASE, SESSION_BASE, WORKSPACES_BASE } from '../src/bridge/routes.js'
import { normalizeBridgeConfig } from '../src/bridge/config.js'
import { readHostWorkspaces } from '../src/host/workspace-source.js'
import { sessionRefOf, isSessionRef } from '../src/shared/session-ref.js'
import { solveInheritedToolset, solveSessionToolset } from '../src/session/toolset-solver.js'
import type { SessionToolsetOverrideView } from '../src/contracts.js'
import type { WorkspaceView } from '../src/workspace/types.js'
import { CAPS, DEFS, MANIFESTS, makeAgent, msg } from './helpers/core-fixture.js'
import { makePoolAndCfg, DEFS as V117_DEFS } from './helpers/v117-fixture.js'
import { MockReq, call } from './helpers/bridge-fixture.js'

const tmpDirs: string[] = []
const cleanup = (): void => {
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true })
}

describe('v1.38 session identity', () => {
  it('derives opaque stable sessionRef and validates format', () => {
    const a = sessionRefOf('sess-raw-1')
    expect(a).toMatch(/^sr_[0-9a-f]{16}$/)
    expect(isSessionRef(a as string)).toBe(true)
    expect(sessionRefOf('sess-raw-1')).toBe(a)
    expect(sessionRefOf('sess-raw-2')).not.toBe(a)
    expect(a).not.toContain('sess-raw-1')
    expect(sessionRefOf('')).toBeNull()
    expect(sessionRefOf(null)).toBeNull()
    expect(isSessionRef('sr_short')).toBe(false)
    expect(isSessionRef('sess-raw-1')).toBe(false)
  })
})

describe('v1.38 host workspace v3 reader', () => {
  it('resolves defaultEnvironmentId via registry.environments.mainDirectory and projects ordered members', () => {
    const headers = [
      { id: 's1', agentPreset: 'standard', createdAt: '2026-01-01T00:00:00Z' },
      { id: 'sub', origin: 'subagent', agentPreset: 'worker' },
      { id: 'side1', origin: 'side', presetId: 'chat' },
      { id: 's2', presetId: 'minimal', createdAt: 'bad' },
      { id: 's1', agentPreset: 'dup' },
    ]
    const facts = readHostWorkspaces({
      workspaceRegistry: {
        environments: {
          mainDirectory: (id: string) => (id === 'env1' ? { path: '/work/v3' } : null),
        },
        list: () => [
          {
            id: 'hw1',
            title: 'V3 WS',
            defaultEnvironmentId: 'env1',
            sessionIds: ['s1', 's2'],
            getSessionHeaders: () => headers,
          },
        ],
      },
    })
    expect(facts).toHaveLength(1)
    expect(facts[0]).toMatchObject({ id: 'hw1', path: '/work/v3', title: 'V3 WS', sessionCount: 2 })
    expect(facts[0]?.sessions?.map((s) => s.ref)).toEqual([sessionRefOf('s1'), sessionRefOf('s2')])
    expect(facts[0]?.sessions?.[0]).toMatchObject({
      presetId: 'standard',
      createdAt: '2026-01-01T00:00:00Z',
    })
    expect(facts[0]?.sessions?.[1]?.presetId).toBe('minimal')
    expect(facts[0]?.sessions?.[1]?.createdAt).toBeUndefined()
  })

  it('falls back to sessionIds when getSessionHeaders throws and skips rows without a directory', () => {
    const facts = readHostWorkspaces({
      workspaceRegistry: {
        list: () => [
          {
            id: 'hw2',
            path: '/work/legacy',
            sessionIds: ['x1', 'x2', 42],
            getSessionHeaders: () => {
              throw new Error('nope')
            },
          },
          { id: 'hw3', defaultEnvironmentId: 'missing' },
        ],
      },
    })
    expect(facts.map((f) => f.id)).toEqual(['hw2'])
    expect(facts[0]?.sessions?.map((s) => s.ref)).toEqual([sessionRefOf('x1'), sessionRefOf('x2')])
  })
})

describe('v1.38 session toolset solver', () => {
  const baseView = (over: Partial<WorkspaceView> = {}): WorkspaceView => ({
    index: 'w1',
    key: 'L:/work/demo',
    mode: 'inherit',
    revision: 1,
    pinnedEff: [],
    denied: new Set<string>(),
    allowed: new Set<string>(['a1', 'a2', 'b1', 'c1']),
    seed: [],
    seedTokens: 0,
    allTokens: 0,
    savedRatio: 0,
    overBudget: false,
    conflicts: [],
    unmatched: { plugins: [], tools: [], tags: [] },
    baseExcluded: [],
    ...over,
  })
  const inheritOverride = (): SessionToolsetOverrideView => ({
    mode: 'inherit',
    revision: 0,
    added: [],
    removed: [],
  })
  const solve = (override: SessionToolsetOverrideView, view: WorkspaceView | null = baseView()) => {
    const { pool, cfg } = makePoolAndCfg()
    pool.rebuild([
      ...V117_DEFS,
      { name: 'c1', description: 'c1 tool', parameters: {} },
      { name: 'gateway_tools', description: 'gw', parameters: {} },
    ])
    pool.setInternalTools(['gateway_tools'])
    const presetTools = ['a1', 'b1']
    const input = {
      presetId: 'standard',
      presetKnown: true,
      presetTools,
      universe: new Set(['a1', 'b1', 'a2', 'c1']),
      view,
      pool: pool.current(),
      cfg: { ...cfg, presetToolsetBaseEnabled: true, admissionPolicy: 'open' as const },
      override,
      baseActive: true,
    }
    const inherited = solveInheritedToolset(input)
    return { inherited, ...solveSessionToolset({ ...input, inherited }) }
  }

  it('inherit mode matches base tools and keeps internal entries unremovable', () => {
    const out = solve(inheritOverride())
    expect(out.inherited.baseTools).toContain('a1')
    expect(out.inherited.baseTools).toContain('b1')
    expect(out.effective.conflicts).toEqual([])
    const custom: SessionToolsetOverrideView = {
      mode: 'custom',
      revision: 1,
      added: ['a2', 'zzz'],
      removed: ['gateway_tools', 'a1', 'nope'],
    }
    const out2 = solve(custom)
    expect(out2.effective.baseTools).not.toContain('a1')
    expect(out2.effective.baseTools).toContain('a2')
    const codes = out2.effective.conflicts.map((c) => c.code)
    expect(codes).toContain('SESSION_REMOVE_INTERNAL')
    expect(codes).toContain('SESSION_REMOVE_NOT_DEFAULT')
    expect(codes).toContain('SESSION_OVERRIDE_UNKNOWN_TOOL')
    expect(out2.effective.addedTools).toEqual(['a2'])
    expect(out2.effective.removedTools).toEqual(['a1'])
  })

  it('workspace scope and deny remain hard upper bounds for added tools', () => {
    const view = baseView({
      mode: 'custom',
      allowed: new Set(['a1', 'a2', 'b1']),
      denied: new Set(['a2']),
      pinnedEff: ['c1'],
    })
    const out = solve(
      { mode: 'custom', revision: 2, added: ['a1', 'a2', 'c1'], removed: ['b1', 'c1'] },
      view,
    )
    const codes = out.effective.conflicts.map((c) => `${c.tool}:${c.code}`)
    expect(codes).toContain('a2:SESSION_ADD_WORKSPACE_DENIED')
    expect(codes).toContain('c1:SESSION_ADD_WORKSPACE_SCOPE')
    expect(out.effective.pinnedTools).toEqual([])
    expect(out.effective.baseTools).not.toContain('b1')
    const a2 = out.tools.find((t) => t.name === 'a2')
    expect(a2?.state).toBe('blocked')
  })
})

describe('v1.38 gateway session projection and bridge routes', () => {
  const build = () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v138-'))
    tmpDirs.push(home)
    const hostRef = sessionRefOf('sess-host')
    const unseenRef = sessionRefOf('sess-unseen')
    const facts = [
      {
        id: 'hw1',
        path: '/work/demo',
        title: 'Demo Workspace',
        sessionCount: 2,
        sessions: [
          { ref: hostRef, presetId: 'standard', createdAt: '2026-01-01T00:00:00Z' },
          { ref: unseenRef, presetId: 'standard' },
        ],
      },
    ]
    const core = new GatewayCore({
      config: {
        admissionPolicy: 'open',
        workspace: { enabled: true },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
      now: () => 1_700_000_000_000,
      hostWorkspaces: { supported: () => true, read: () => facts },
      resolvePresetId: (agent) =>
        (agent as { sessionId?: string }).sessionId === 'sess-host' ? 'standard' : null,
    })
    core.refreshPoolFromTools()
    for (const m of MANIFESTS) core.declare(m as never)
    core.setInternalTools(['gateway_tools'])
    core.setHostPresetTools({ standard: ['a1', 'b1'] }, [])
    const agent = makeAgent('sess-host', '/work/demo')
    return { core, agent, hostRef, unseenRef }
  }

  it('lists workspace members with runtime state, preset inheritance, pagination, and opaque refs only', async () => {
    try {
      const { core, agent, hostRef, unseenRef } = build()
      core.onAgentCreated(agent)
      await core.onPreStep(agent, msg('hello'))
      const list = core.listWorkspaces()
      expect(list.some((w) => w.index === 'w1')).toBe(true)
      expect(list.find((w) => w.index === 'w1')?.sessionCount).toBe(2)

      const page = core.listWorkspaceSessions('w1', { offset: 0, limit: 20 })
      expect(page).not.toBeNull()
      expect(page?.total).toBe(2)
      expect(page?.hostWorkspace).toEqual({ id: 'hw1', sessionCount: 2 })
      expect(page?.sessions.map((s) => s.ref)).toEqual([hostRef, unseenRef])
      const live = page?.sessions[0]
      expect(live).toMatchObject({
        source: 'host',
        runtimeIndex: 's1',
        runtimeState: 'live',
        workspaceIndex: 'w1',
        presetId: 'standard',
        toolset: { mode: 'inherit', revision: 0 },
      })
      expect(live?.toolset.inheritedCount).toBeGreaterThan(0)
      expect(page?.sessions[1]).toMatchObject({
        source: 'host',
        runtimeState: 'unseen',
        presetId: 'standard',
      })
      expect(JSON.stringify(page)).not.toContain('sess-host')
      expect(JSON.stringify(page)).not.toContain('sess-unseen')
      expect(JSON.stringify(page)).not.toContain('/work/demo')

      const second = core.listWorkspaceSessions('w1', { offset: 1, limit: 1 })
      expect(second?.sessions.map((s) => s.ref)).toEqual([unseenRef])
      expect(core.listWorkspaceSessions('w9')).toBeNull()
    } finally {
      cleanup()
    }
  })

  it('returns session toolset detail, status refs, and respects workspace deny changes', async () => {
    try {
      const { core, agent, hostRef, unseenRef } = build()
      core.onAgentCreated(agent)
      await core.onPreStep(agent, msg('hello'))
      const detail = core.getSessionToolset(hostRef)
      expect(detail).not.toBeNull()
      expect(detail).toMatchObject({
        ref: hostRef,
        workspaceIndex: 'w1',
        workspaceTitle: 'Demo Workspace',
        hostWorkspaceId: 'hw1',
        source: 'host',
        presetId: 'standard',
        presetKnown: true,
        revision: 0,
      })
      expect(detail?.runtime).toMatchObject({ index: 's1', state: 'live', steps: 1 })
      expect(detail?.inherited.baseTools).toContain('a1')
      expect(detail?.inherited.baseTools).toContain('b1')
      expect(detail?.effective.baseTools).toEqual(expect.arrayContaining(['a1', 'b1']))
      expect(JSON.stringify(detail)).not.toContain('sess-host')

      const unseen = core.getSessionToolset(unseenRef)
      expect(unseen).toMatchObject({ runtime: null, source: 'host', presetKnown: true })
      expect(unseen?.inherited.baseTools).toContain('a1')
      expect(core.getSessionToolset('sr_0000000000000000')).toBeNull()

      const status = core.status('sess-host')
      expect(status.sessions[0]?.sessionRef).toBe(hostRef)
      expect(status.session?.sessionRef).toBe(hostRef)
      expect(JSON.stringify(status)).not.toContain('"sess-host"')

      const w = core.getWorkspace('w1')
      expect(w).not.toBeNull()
      const put = await core.putWorkspace('w1', { denied: ['b1'] }, { ifMatch: w?.revision ?? 0 })
      expect(put.ok).toBe(true)
      const denied = core.getSessionToolset(hostRef)
      expect(denied?.effective.baseTools).not.toContain('b1')
      expect(denied?.tools.find((t) => t.name === 'b1')?.state).toBe('blocked')
    } finally {
      cleanup()
    }
  })

  it('serves workspace sessions and session detail through the HTTP bridge', async () => {
    try {
      const { core, agent, hostRef } = build()
      core.onAgentCreated(agent)
      await core.onPreStep(agent, msg('hello'))
      const bridge = createBridge({
        getService: () => core,
        config: normalizeBridgeConfig({ enabled: true }),
      })
      const listRes = await call(bridge, 'GET', `${WORKSPACES_BASE}/w1/sessions?offset=0&limit=10`)
      expect(listRes.statusCode).toBe(200)
      expect(listRes.json().ok).toBe(true)
      expect(listRes.json().data.total).toBe(2)
      expect(listRes.text).not.toContain('sess-host')

      const detailRes = await call(bridge, 'GET', `${SESSION_BASE}/${hostRef}`)
      expect(detailRes.statusCode).toBe(200)
      expect(detailRes.json().data.ref).toBe(hostRef)
      expect(detailRes.headers.etag).toBeTruthy()

      const bad = await call(bridge, 'GET', `${SESSION_BASE}/not-a-ref`)
      expect(bad.statusCode).toBe(400)
      expect(bad.json().code).toBe('GW-E-601')
      const missing = await call(bridge, 'GET', `${SESSION_BASE}/sr_0000000000000000`)
      expect(missing.statusCode).toBe(404)
      expect(missing.json().code).toBe('GW-E-504')
      const wrongMethod = await call(bridge, 'PUT', `${SESSION_BASE}/${hostRef}`, {
        headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:1' },
        body: '{}',
        origin: 'http://127.0.0.1:1',
      })
      expect(wrongMethod.statusCode).toBe(405)
      const missingWs = await call(bridge, 'GET', `${WORKSPACES_BASE}/w99/sessions`)
      expect(missingWs.statusCode).toBe(404)
      expect(missingWs.json().code).toBe('GW-E-612')
      expect(API_BASE).toBe('/api/tool-gateway')
    } finally {
      cleanup()
    }
  })

  it('returns 503 when the bridge service lacks v1.38 session methods', async () => {
    const bridge = createBridge({
      getService: () => ({ status: () => ({ sessions: [] }), explain: () => null }) as never,
      config: normalizeBridgeConfig({ enabled: true }),
    })
    const a = await call(bridge, 'GET', `${WORKSPACES_BASE}/w1/sessions`)
    expect(a.statusCode).toBe(503)
    expect(a.json().code).toBe('GW-E-604')
    const b = await call(bridge, 'GET', `${SESSION_BASE}/${sessionRefOf('x')}`)
    expect(b.statusCode).toBe(503)
    expect(b.json().code).toBe('GW-E-604')
    expect(MockReq).toBeTruthy()
  })
})
