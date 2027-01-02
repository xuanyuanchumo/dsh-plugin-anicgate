import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyDecision, decideStep } from '../src/policy/decide.js'
import { createSessionState } from '../src/session/session.js'
import { solveInheritedToolset, solveSessionToolset } from '../src/session/toolset-solver.js'
import { applyWorkspacePatch, clearViewCache, composeWorkspaceView } from '../src/workspace/view.js'
import { sessionRefOf } from '../src/shared/session-ref.js'
import { setLocale } from '../src/client/i18n/dict.js'
import { ZH_WORKFLOW_MESSAGES } from '../src/client/i18n/messages.workflow.zh.js'
import { EN_WORKFLOW_MESSAGES } from '../src/client/i18n/messages.workflow.en.js'
import { buildWorkflowSteps } from '../src/client/pages/overview/workflow.js'
import type { ConfigEnvelope, GatewayStatus } from '../src/client/types.js'
import type { SessionState } from '../src/model/types.js'
import { ctx, makePool } from './helpers/policy-fixture.js'
import { cleanupTmpDirs, makeAgent, makeCore } from './helpers/core-fixture.js'

const root = join(import.meta.dirname, '..')
const read = (rel: string): string => readFileSync(join(root, rel), 'utf8')
const splitLines = (rel: string): number => read(rel).split(/\r?\n/).length

afterEach(() => {
  cleanupTmpDirs()
  clearViewCache()
  setLocale('zh')
})

describe('v1.44 removal × dynamic activation reconciliation closure', () => {
  it('still reconciles removed tools that were feedback/manual activated (workspace deny clears all sources)', () => {
    clearViewCache()
    const { pool, cfg } = makePool({
      baseTools: ['a_read'],
      allowEmptyBase: true,
      admissionPolicy: 'open',
      unmanagedPolicy: 'pass-through',
      autoUnlock: true,
      maxUnlockPerStep: 2,
      unlockCooldownSteps: 0,
    })
    const prof = applyWorkspacePatch(
      null,
      { mode: 'custom', pinned: [], denied: ['shell', 'test_run'] },
      { key: 'L:c:/proj/x', roots: ['c:/proj/x'], now: 1000, defaultAutoPullMode: 'off' },
    )
    const view = composeWorkspaceView('w1', prof, 1, pool.current(), cfg)
    const state: SessionState = {
      ...createSessionState('S1', 1000),
      baseSet: [],
      activeSet: new Set(['shell', 'test_run']),
      feedbackActivated: new Set(['shell']),
      manualActivated: new Set(['test_run']),
      denied: new Set<string>(),
    }
    const d = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({
        stepKey: 'r1',
        workspaceView: view,
        sessionToolset: { mode: 'custom', added: [], removed: ['shell', 'test_run'] },
      }),
    })
    const next = applyDecision(state, d)
    // v1.43 的 continue 会跳过后续对账；v1.44 起被移除但动态/手工激活的工具仍受工作空间禁止约束。
    expect(next.activeSet.has('shell')).toBe(false)
    expect(next.activeSet.has('test_run')).toBe(false)
    expect(next.activeSet.has('a_read')).toBe(true)
    expect(d.nextState.feedbackActivated?.has('shell')).toBe(false)
    expect(d.nextState.manualActivated?.has('test_run')).toBe(false)
    expect(
      d.reasons
        .filter((r) => r.type === 'workspace_reconcile')
        .map((r) => r.tool)
        .sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(['shell', 'test_run'])
  })

  it('keeps the v1.43 guarantee: removed + dynamic activated tools stay active when in policy scope', () => {
    clearViewCache()
    const { pool, cfg } = makePool({
      baseTools: ['a_read'],
      allowEmptyBase: true,
      admissionPolicy: 'open',
      unmanagedPolicy: 'pass-through',
      autoUnlock: true,
      unlockCooldownSteps: 0,
    })
    const view = composeWorkspaceView(null, null, 1, pool.current(), cfg)
    const state: SessionState = {
      ...createSessionState('S2', 1000),
      baseSet: [],
      activeSet: new Set(['shell', 'test_run']),
      feedbackActivated: new Set(['shell']),
      manualActivated: new Set(['test_run']),
    }
    const d = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({
        stepKey: 'r2',
        workspaceView: view,
        sessionToolset: { mode: 'custom', added: [], removed: ['shell', 'test_run'] },
      }),
    })
    const next = applyDecision(state, d)
    expect(next.activeSet.has('shell')).toBe(true)
    expect(next.activeSet.has('test_run')).toBe(true)
    expect(next.feedbackActivated?.has('shell')).toBe(true)
    expect(next.manualActivated?.has('test_run')).toBe(true)
    expect(d.reasons.some((r) => r.type === 'session_override')).toBe(false)
  })

  it('drops a kept removed tool when it becomes unavailable', () => {
    clearViewCache()
    const { pool, cfg } = makePool({
      baseTools: ['a_read'],
      allowEmptyBase: true,
      admissionPolicy: 'open',
      unmanagedPolicy: 'pass-through',
      autoUnlock: true,
      unlockCooldownSteps: 0,
    })
    pool.reportAvailability({ toolName: 'shell', available: false, revision: 1, checkedAt: 't' })
    expect(pool.current().byName.get('shell')?.availability?.available).toBe(false)
    const state: SessionState = {
      ...createSessionState('S3', 1000),
      baseSet: [],
      activeSet: new Set(['shell']),
      feedbackActivated: new Set(['shell']),
    }
    const d = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({
        stepKey: 'r3',
        sessionToolset: { mode: 'custom', added: [], removed: ['shell'] },
      }),
    })
    expect(d.nextState.activeSet?.has('shell')).toBe(false)
    expect(d.nextState.feedbackActivated?.has('shell')).toBe(false)
    expect(d.reasons).toContainEqual({ type: 'suspended_unavailable', tool: 'shell' })
  })
})

describe('v1.44 session toolset solver × unmanaged deny policy parity', () => {
  const solve = (
    override: { mode: 'inherit' | 'custom'; added?: string[]; removed?: string[] },
    baseTools: string[] = ['a_read', 'misc'],
  ) => {
    const { pool, cfg } = makePool({
      baseTools,
      allowEmptyBase: true,
      admissionPolicy: 'open',
      unmanagedPolicy: 'deny',
    })
    const snap = pool.current()
    const presetTools = ['a_read', 'a_write', 'shell', 'test_run', 'misc']
    const universe = new Set(presetTools)
    const inherited = solveInheritedToolset({
      presetKnown: true,
      presetTools,
      universe,
      view: null,
      pool: snap,
      cfg,
      baseActive: true,
      presetId: 'p',
    })
    return solveSessionToolset({
      presetId: 'p',
      presetKnown: true,
      presetTools,
      universe,
      view: composeWorkspaceView(null, null, 1, snap, cfg),
      pool: snap,
      cfg,
      override: { revision: 1, ...override },
      baseActive: true,
      inherited,
    })
  }

  it('rejects adding unmanaged tools as conflicts and blocks inherited unmanaged candidates under deny', () => {
    const res = solve({ mode: 'custom', added: ['misc', 'shell'], removed: [] }, ['a_read'])
    expect(res.effective.conflicts).toContainEqual({ tool: 'misc', code: 'SESSION_ADD_UNMANAGED' })
    expect(res.effective.baseTools).not.toContain('misc')
    expect(res.effective.baseTools).toContain('a_read')
    expect(res.effective.baseTools).toContain('shell')
    const misc = res.tools.find((t) => t.name === 'misc')
    expect(misc?.included).toBe(false)
    expect(misc?.state).toBe('blocked')
    expect(misc?.reasonCode).toBe('SESSION_ADD_UNMANAGED')

    const inherit = solve({ mode: 'inherit' }, ['a_read', 'misc'])
    expect(inherit.effective.baseTools).toEqual(['a_read'])
    const inheritedMisc = inherit.tools.find((t) => t.name === 'misc')
    expect(inheritedMisc?.included).toBe(false)
    expect(inheritedMisc?.reasonCode).toBe('UNMANAGED_DENIED')
  })

  it('keeps managed adds fully effective and unchanged inherit preview', () => {
    const res = solve({ mode: 'custom', added: ['shell'], removed: ['misc'] })
    expect(res.effective.conflicts).toEqual([])
    expect(res.effective.baseTools).toContain('shell')
    const inherit = solve({ mode: 'inherit' })
    expect(inherit.effective.conflicts).toEqual([])
    expect(inherit.effective.baseTools).toEqual(['a_read'])
    expect(inherit.tools.find((t) => t.name === 'misc')?.reasonCode).toBe('UNMANAGED_DENIED')
  })
})

describe('v1.44 putSessionToolset applies host visibility synchronously', () => {
  it('tightens host restrict immediately after PUT removal without waiting for the next pre-step', async () => {
    const core = makeCore({
      admissionPolicy: 'open',
      baseTools: ['a1', 'b1'],
      allowEmptyBase: true,
      autoUnlock: true,
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const ag = makeAgent('S4', 'C:/W/S4')
    const ref = sessionRefOf('S4') as string
    await core.onPreStep(ag, { messages: [], stepKey: 'p1' })
    const before = ag.log.deny.at(-1) ?? []
    expect(before).not.toContain('b1')
    const callsBefore = ag.log.deny.length

    const put = await core.putSessionToolset(
      ref,
      { mode: 'custom', removed: ['b1'] },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    expect(ag.log.deny.length).toBe(callsBefore + 1)
    const after = ag.log.deny.at(-1) ?? []
    expect(after).toContain('b1')
    expect(after).not.toContain('a1')
    expect(core.sessionState('S4')?.activeSet.has('b1')).toBe(false)
    expect(core.sessionState('S4')?.appliedNames ?? []).not.toContain('b1')

    await core.onPreStep(ag, { messages: [], stepKey: 'p2' })
    const next = core.sessionState('S4')!
    expect(next.activeSet.has('b1')).toBe(false)
    expect(next.baseSet.includes('b1')).toBe(false)
  })
})

describe('v1.44 frontend workflow & UI defect regressions (static)', () => {
  it('fixes session toolset editor button props/classes, drawer empty state and config idle hint', () => {
    const toolsets = read('src/client/pages/workspaces/session-toolsets.ts')
    expect(toolsets).not.toContain("kind: 'primary'")
    expect(toolsets).not.toContain("kind: 'ghost'")
    expect(toolsets).toContain("variant: 'primary'")
    expect(toolsets).toContain("variant: 'ghost'")
    expect(toolsets).toContain("'tg-btn tg-btn--primary'")
    expect(toolsets).not.toContain("'tg-btn tg-btn-primary'")
    const drawer = read('src/client/session-drawer.ts')
    expect(drawer).toContain("'gateway.drawer.emptyDetail'")
    expect(drawer).not.toContain(
      "editor.loading ? 'gateway.ws.sessions.loading' : 'gateway.ws.sessions.loading'",
    )
    const config = read('src/client/pages/Config.ts')
    expect(config).toContain("t('gateway.config.idleHint')")
    expect(config).not.toContain("t('gateway.overview.ws.normal')")
  })

  it('wires the closed-loop workflow card and session toolset card across tabs without breaking line ceilings', () => {
    const app = read('src/client/app.ts')
    expect(app).toContain('七标签页')
    expect(app).toContain('goSession')
    expect(app).toContain('sessionsCount: status.sessions.length')
    expect(app).toContain('onNavigate: goSession')
    const view = read('src/client/pages/overview/view.ts')
    expect(view).toContain('h(WorkflowCard, {')
    expect(view).toContain('onPickSession: props.onPickSession')
    const session = read('src/client/pages/Session.ts')
    expect(session).toContain('SessionToolsetCard')
    expect(session).toContain("'gateway.session.notSelected'")
    expect(session).toContain("'gateway.session.pickDefault'")
    expect(session).toContain("'audit'")
    const workflow = read('src/client/pages/overview/workflow.ts')
    for (const id of ['config', 'workspaces', 'session', 'pool', 'audit']) {
      expect(workflow).toContain(`id: '${id}'`)
    }
    expect(workflow).toContain("'data-workflow-step'")
    const css = read('src/client/panel-css.ts')
    expect(css).toContain('.tg-workflow')
    expect(css).toContain('.tg-card-actions')
    expect(splitLines('src/client/panel-css.ts')).toBeLessThanOrEqual(230)
    expect(splitLines('src/client/app.ts')).toBeLessThanOrEqual(500)
    expect(splitLines('src/policy/decide.ts')).toBeLessThanOrEqual(500)
    expect(splitLines('src/client/i18n/messages.zh.ts')).toBeLessThanOrEqual(500)
    expect(splitLines('src/client/i18n/messages.en.ts')).toBeLessThanOrEqual(500)
  })

  it('derives the five workflow steps from status with decisive session/config states', () => {
    const status = {
      gateway: {
        version: '1.44.0',
        enabled: true,
        mode: 'scope-restrict',
        effectiveMode: 'scope-restrict',
        degraded: false,
        workspaces: { total: 2, configured: 1, hostSupported: true, hostSynced: 1 },
      },
      pool: { available: 4, managed: 3, unmanaged: 1 },
      session: null,
      sessions: [{ index: 's1' }],
    } as unknown as GatewayStatus
    const cfg = { revision: 7, config: {} } as unknown as ConfigEnvelope
    const steps = buildWorkflowSteps({ status, cfg, sessionsCount: 1, defaultSessionIdx: 's1' })
    expect(steps.map((s) => s.id)).toEqual(['config', 'workspaces', 'session', 'pool', 'audit'])
    expect(steps[0]?.desc).toContain('r7')
    expect(steps[2]?.pickSession).toBe(true)
    expect(steps[2]?.badgeKind).toBe('warning')
    expect(steps[2]?.desc).toContain('s1')
    expect(steps[3]?.badgeKind).toBe('info')
    expect(steps[4]?.extra?.tab).toBe('diagnostics')

    const noCfg = buildWorkflowSteps({ status, cfg: null, sessionsCount: 0 })
    expect(noCfg[0]?.badgeKind).toBe('warning')
    expect(noCfg[2]?.pickSession).toBeUndefined()
    expect(noCfg[2]?.badgeKind).toBe('muted')

    const withSession = {
      ...status,
      session: {
        index: 's2',
        steps: 9,
        activeSet: ['a', 'b'],
        visibleCount: 5,
      },
    } as unknown as GatewayStatus
    const picked = buildWorkflowSteps({ status: withSession, cfg })
    expect(picked[2]?.badgeKind).toBe('success')
    expect(picked[2]?.desc).toContain('s2')
    expect(picked[2]?.desc).toContain('9')
  })

  it('keeps workflow i18n keys present in both zh and en dictionaries', () => {
    const zhKeys = Object.keys(ZH_WORKFLOW_MESSAGES).sort()
    const enKeys = Object.keys(EN_WORKFLOW_MESSAGES).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of zhKeys) {
      expect(ZH_WORKFLOW_MESSAGES[key]?.trim()).toBeTruthy()
      expect(EN_WORKFLOW_MESSAGES[key]?.trim()).toBeTruthy()
    }
  })
})
