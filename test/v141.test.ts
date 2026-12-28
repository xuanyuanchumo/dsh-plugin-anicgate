import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizeConfig } from '../src/config.js'
import { PoolRegistry, type HostToolDef } from '../src/pool/pool.js'
import { resolveBase } from '../src/policy/base.js'
import { decideStep } from '../src/policy/decide.js'
import { createSessionState } from '../src/session/session.js'
import { applyWorkspacePatch, composeWorkspaceView, clearViewCache } from '../src/workspace/view.js'
import {
  EFFECTIVE_TOOL_QUOTA_HARD,
  effectiveBaseToolsLimit,
  effectiveFeedbackQueueLimit,
  effectiveSessionCallCountLimit,
  effectiveSessionPromotedLimit,
} from '../src/shared/limits.js'
import { GatewayCore } from '../src/gateway/core.js'
import { sessionRefOf } from '../src/shared/session-ref.js'
import {
  CAPS,
  DEFS,
  MANIFESTS,
  cleanupTmpDirs,
  denialOf,
  makeAgent,
  makeCore,
} from './helpers/core-fixture.js'
import { ctx, makePool } from './helpers/policy-fixture.js'

const localDirs: string[] = []
afterEach(() => {
  cleanupTmpDirs()
  for (const d of localDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('v1.41 dynamic quota ceilings', () => {
  it('expands baseTools capacity to explicit tools while honoring 0 and hard guard', () => {
    expect(effectiveBaseToolsLimit(24, 30)).toBe(30)
    expect(effectiveBaseToolsLimit(24, 5)).toBe(24)
    expect(effectiveBaseToolsLimit(0, 30)).toBe(0)
    expect(effectiveBaseToolsLimit(24, 5000)).toBe(EFFECTIVE_TOOL_QUOTA_HARD)
    expect(effectiveSessionPromotedLimit(4)).toBe(16)
    expect(effectiveSessionPromotedLimit(310)).toBe(310)
    expect(effectiveSessionPromotedLimit(9000)).toBe(EFFECTIVE_TOOL_QUOTA_HARD)
    expect(effectiveSessionCallCountLimit(10)).toBe(128)
    expect(effectiveSessionCallCountLimit(1000)).toBe(1000)
    expect(effectiveFeedbackQueueLimit(10)).toBe(64)
    expect(effectiveFeedbackQueueLimit(310)).toBe(310)
  })

  it('resolveBase keeps 30 explicit baseTools without 24-cap truncation', () => {
    const defs: HostToolDef[] = Array.from({ length: 30 }, (_, i) => ({
      name: `base_${i}`,
      description: `base tool ${i}`,
      parameters: {},
    }))
    const cfg = normalizeConfig({
      baseTools: defs.map((d) => d.name),
      maxBaseTools: 24,
      admissionPolicy: 'open',
      unmanagedPolicy: 'progressive',
    }).config
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild(defs)
    const r = resolveBase(pool.current(), cfg)
    expect(r.baseSet).toHaveLength(30)
    expect(r.truncated).toBe(false)
  })
})

describe('v1.41 first-call NOT_ACTIVE then immediate release', () => {
  const openCfg = (extra: Record<string, unknown> = {}) =>
    ({
      admissionPolicy: 'open',
      baseTools: [],
      allowEmptyBase: true,
      autoUnlock: true,
      workspace: { autoPull: { mode: 'off' } },
      ...extra,
    }) as Record<string, unknown>

  it('blocks only the first hidden call, immediately releases same-batch retries and next steps', async () => {
    const core = makeCore(openCfg())
    await core.init()
    const ag = makeAgent('F1', 'C:\\W\\F1')
    await core.onPreStep(ag, { messages: [], stepKey: 'f1' })
    const guard = ag.log.guards[0]!
    const first = denialOf(guard({ name: 'a1', agent: ag }))
    expect(first?.info?.code).toBe('NOT_ACTIVE')
    expect(first?.reason).toContain('NOT_ACTIVE')
    const state = core.sessionState('F1')!
    expect(state.activeSet.has('a1')).toBe(true)
    expect(state.feedbackActivated?.has('a1')).toBe(true)
    expect(state.feedbackQueue).toContain('a1')
    // 同一步并行/重试调用：立即放行，不再返回 NOT_ACTIVE
    expect(guard({ name: 'a1', agent: ag })).toBeUndefined()
    expect(guard({ name: 'a1', agent: ag })).toBeUndefined()
    await core.onPreStep(ag, { messages: [], stepKey: 'f2' })
    const next = core.sessionState('F1')!
    expect(next.feedbackQueue).toEqual([])
    expect(next.activeSet.has('a1')).toBe(true)
    expect(guard({ name: 'a1', agent: ag })).toBeUndefined()
    const audits = core.auditLog.list()
    expect(audits.filter((e) => e.kind === 'hidden_call_blocked' && e.tool === 'a1')).toHaveLength(
      1,
    )
    expect(audits.filter((e) => e.kind === 'feedback_unlock' && e.tool === 'a1')).toHaveLength(1)
  })

  it('drains a legacy persisted feedbackQueue entry and immediately releases retries', async () => {
    const core = makeCore(openCfg())
    await core.init()
    const ag = makeAgent('Q1', 'C:\\W\\Q1')
    await core.onPreStep(ag, { messages: [], stepKey: 'q1' })
    const state = core.sessionState('Q1')!
    state.feedbackQueue.push('a2')
    const guard = ag.log.guards[0]!
    const first = denialOf(guard({ name: 'a2', agent: ag }))
    expect(first?.info?.code).toBe('NOT_ACTIVE')
    expect(core.sessionState('Q1')?.activeSet.has('a2')).toBe(true)
    expect(core.sessionState('Q1')?.feedbackActivated?.has('a2')).toBe(true)
    expect(guard({ name: 'a2', agent: ag })).toBeUndefined()
    expect(core.metrics.snapshot()['feedback_immediate_unlock_total']).toBe(1)
  })

  it('never auto-reunlocks an explicitly deactivated tool', async () => {
    const core = makeCore(openCfg({ baseTools: ['b1'] }))
    await core.init()
    const ag = makeAgent('D1', 'C:\\W\\D1')
    await core.onPreStep(ag, { messages: [], stepKey: 'd1' })
    expect(core.sessionState('D1')?.activeSet.has('b1')).toBe(true)
    core.handleGatewayTools('D1', { action: 'deactivate', tools: ['b1'] })
    const guard = ag.log.guards[0]!
    const res = denialOf(guard({ name: 'b1', agent: ag }))
    expect(res?.info?.code).toBe('NOT_ACTIVE')
    expect(res?.reason).toContain('未加入自动解锁候选')
    const state = core.sessionState('D1')!
    expect(state.activeSet.has('b1')).toBe(false)
    expect(state.feedbackActivated?.has('b1')).toBe(false)
    expect(state.feedbackQueue).not.toContain('b1')
  })

  it('preserves feedbackActivated tools across workspace switch when new view allows them', () => {
    clearViewCache()
    const { pool, cfg } = makePool({ admissionPolicy: 'open', baseTools: ['a_read'] })
    const prof = applyWorkspacePatch(
      null,
      { mode: 'custom' },
      { key: 'L:c:/proj/b', roots: ['c:/proj/b'], now: 1000, defaultAutoPullMode: 'suggest' },
    )
    const view = composeWorkspaceView('w2', prof, 1, pool.current(), cfg)
    const state = {
      ...createSessionState('SW', 1000),
      workspaceKey: 'L:c:/proj/a',
      activeSet: new Set(['a_read', 'test_run']),
      feedbackActivated: new Set(['test_run']),
      appliedNames: ['a_read', 'test_run'],
    }
    const d = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'sw1', workspaceView: view, workspaceSwitched: true }),
    })
    expect(d.nextState.activeSet?.has('test_run')).toBe(true)
    expect(d.reasons.some((r) => r.type === 'workspace_switch' && r.tool === 'test_run')).toBe(
      false,
    )
  })
})

describe('v1.41 session toolset includes root-plugin universe tools', () => {
  it('lists root1 as inSessionUniverse and accepts it in custom added overrides', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v141-'))
    localDirs.push(home)
    const hostRef = sessionRefOf('sess-root') as string
    const facts = [
      {
        id: 'hw1',
        path: '/work/demo',
        title: 'Demo Workspace',
        sessionCount: 1,
        sessions: [{ ref: hostRef, presetId: 'standard' }],
      },
    ]
    const defs: HostToolDef[] = [
      ...DEFS,
      { name: 'root1', description: 'root scope plugin tool', parameters: {} },
    ]
    const manifests = [
      ...MANIFESTS,
      {
        schemaVersion: 1 as const,
        plugin: { id: 'rootp', version: '1' },
        tool: { name: 'root1' },
        tags: ['read'],
      },
    ]
    const core = new GatewayCore({
      config: { admissionPolicy: 'open', workspace: { enabled: true } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => defs,
      now: () => 1_700_000_000_000,
      hostWorkspaces: { supported: () => true, read: () => facts },
      resolvePresetId: (agent) =>
        (agent as { sessionId?: string }).sessionId === 'sess-root' ? 'standard' : null,
    })
    core.refreshPoolFromTools()
    for (const m of manifests) core.declare(m as never)
    core.setInternalTools(['gateway_tools'])
    core.setHostPresetTools({ standard: ['a1', 'b1'] }, ['root1'])
    await core.init()
    const detail = core.getSessionToolset(hostRef)
    expect(detail?.tools.find((t) => t.name === 'root1')).toMatchObject({
      inPreset: false,
      inSessionUniverse: true,
      state: 'excluded',
    })
    const put = await core.putSessionToolset(
      hostRef,
      { mode: 'custom', added: ['root1'] },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    if (put.ok) expect(put.detail?.effective.baseTools).toContain('root1')
    expect(detail ? JSON.stringify(detail).includes('sess-root') : false).toBe(false)
  })
})
