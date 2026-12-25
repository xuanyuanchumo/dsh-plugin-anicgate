import { describe, expect, it } from 'vitest'

import { applyDecision, decideStep } from '../src/policy/decide.js'
import { createSessionState } from '../src/session/session.js'
import { applyWorkspacePatch, composeWorkspaceView, clearViewCache } from '../src/workspace/view.js'
import type { SessionState } from '../src/model/types.js'

import { makePool, ctx } from './helpers/policy-fixture.js'

describe('decideStep', () => {
  it('applies workspace view: denied blocks, scope blocks, pinned seeds and base excluded', () => {
    clearViewCache()
    const { pool, cfg } = makePool({
      baseTools: ['a_read'],
      maxUnlockPerStep: 3,
      unlockCooldownSteps: 0,
    })
    const prof = applyWorkspacePatch(
      null,
      { mode: 'custom', pinned: ['a_read', 'a_write'], denied: ['shell'] },
      { key: 'L:c:/proj/a', roots: ['c:/proj/a'], now: 1000, defaultAutoPullMode: 'suggest' },
    )
    const view = composeWorkspaceView('w1', prof, 1, pool.current(), cfg)
    expect(view.pinnedEff).toEqual(['a_read', 'a_write'])
    expect([...view.denied]).toEqual(['shell'])
    expect(view.seed).toEqual(['a_read', 'a_write'])
    expect(view.overBudget).toBe(false)

    let state: SessionState = {
      ...createSessionState('W', 1000),
      workspaceKey: 'L:c:/proj/a',
      pinnedSnapshot: ['a_read', 'a_write'],
    }
    const d1 = decideStep({
      state,
      pool: pool.current(),
      texts: ['使用 shell 和 test_run'],
      cfg,
      ctx: ctx({ stepKey: 'w1', workspaceView: view }),
    })
    expect(d1.blocked).toContainEqual({ name: 'shell', code: 'WORKSPACE_DENIED' })
    expect(d1.nextState.activeSet!.has('a_read')).toBe(true)
    expect(d1.nextState.activeSet!.has('a_write')).toBe(true)
    expect(d1.nextState.activeSet!.has('test_run')).toBe(true)
    expect(d1.nextState.activeSet!.has('shell')).toBe(false)
    state = applyDecision(state, d1)

    // in-scope restriction: allow only plugin pb (shell) — active a_* removed; explicit scope blocked
    const scoped = applyWorkspacePatch(
      null,
      {
        mode: 'custom',
        pinned: ['a_read'],
        scope: { restrict: true, allowPlugins: ['pb'], allowTools: [], allowTags: [] },
      },
      { key: 'L:c:/proj/s', roots: ['c:/proj/s'], now: 1000, defaultAutoPullMode: 'suggest' },
    )
    const view2 = composeWorkspaceView('w2', scoped, 2, pool.current(), cfg)
    expect(view2.conflicts).toContainEqual({
      tool: 'a_read',
      code: 'WORKSPACE_PINNED_OUT_OF_SCOPE',
    })
    expect(view2.allowed.has('a_read')).toBe(false)
    expect(view2.allowed.has('shell')).toBe(true)
    expect(view2.baseExcluded).toEqual(['a_read'])
    expect(view2.seed).toEqual([])
    const s2: SessionState = {
      ...createSessionState('W2', 1000),
      workspaceKey: 'L:c:/proj/s',
      pinnedSnapshot: ['a_read'],
      activeSet: new Set(['a_read']),
      appliedNames: ['a_read'],
    }
    const d2 = decideStep({
      state: s2,
      pool: pool.current(),
      texts: ['使用 a_write'],
      cfg,
      ctx: ctx({ stepKey: 'w2', workspaceView: view2 }),
    })
    expect(d2.nextState.activeSet!.has('a_read')).toBe(false)
    expect(d2.reasons.map((r) => r.type)).toContain('workspace_reconcile')
    expect(d2.blocked).toContainEqual({ name: 'a_write', code: 'WORKSPACE_SCOPE_BLOCKED' })

    // inherit view uses full scope
    const inherit = composeWorkspaceView(null, null, 3, pool.current(), cfg)
    expect(inherit.mode).toBe('inherit')
    expect(inherit.seed).toEqual(['a_read'])
    expect(inherit.allowed.size).toBe(5)
  })

  it('drops workspace-unlocked tools on workspace switch (P-08)', () => {
    clearViewCache()
    const { pool, cfg } = makePool({
      baseTools: ['a_read'],
      maxUnlockPerStep: 3,
      unlockCooldownSteps: 0,
    })
    const profA = applyWorkspacePatch(
      null,
      { mode: 'custom', pinned: ['a_read', 'a_write'] },
      { key: 'L:c:/proj/a', roots: ['c:/proj/a'], now: 1000, defaultAutoPullMode: 'suggest' },
    )
    const viewA = composeWorkspaceView('w1', profA, 1, pool.current(), cfg)
    const profB = applyWorkspacePatch(
      null,
      { mode: 'custom', pinned: ['a_read'] },
      { key: 'L:c:/proj/b', roots: ['c:/proj/b'], now: 1000, defaultAutoPullMode: 'suggest' },
    )
    const viewB = composeWorkspaceView('w2', profB, 2, pool.current(), cfg)
    // 模拟 core.workspaceStep：首步冻结 pinnedSnapshot，切换时替换为新空间的 pinned
    let state: SessionState = {
      ...createSessionState('S', 1000),
      workspaceKey: 'L:c:/proj/a',
      pinnedSnapshot: ['a_read', 'a_write'],
    }
    state = applyDecision(
      state,
      decideStep({
        state,
        pool: pool.current(),
        texts: ['使用 test_run'],
        cfg,
        ctx: ctx({ stepKey: 's1', workspaceView: viewA }),
      }),
    )
    expect([...state.activeSet].sort()).toEqual(['a_read', 'a_write', 'test_run'])
    const switchedState: SessionState = {
      ...state,
      workspaceKey: 'L:c:/proj/b',
      pinnedSnapshot: ['a_read'],
    }
    const d = decideStep({
      state: switchedState,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's2', workspaceView: viewB, workspaceSwitched: true }),
    })
    expect([...d.nextState.activeSet!].sort()).toEqual(['a_read'])
    expect(d.reasons).toContainEqual({ type: 'workspace_switch', tool: 'a_write' })
    expect(d.reasons).toContainEqual({ type: 'workspace_switch', tool: 'test_run' })
  })

  it('keeps transiently blocked feedback candidates for the next step (U-02)', () => {
    const { pool, cfg } = makePool({
      maxUnlockPerStep: 1,
      unlockCooldownSteps: 0,
      baseTools: ['a_read'],
    })
    let state = createSessionState('F', 1000)
    state = applyDecision(
      state,
      decideStep({ state, pool: pool.current(), texts: [], cfg, ctx: ctx({ stepKey: 'f1' }) }),
    )
    state.feedbackQueue = ['a_write', 'shell', 'test_run']
    const d = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'f2' }),
    })
    expect(d.reasons.filter((r) => r.type === 'feedback_unlock').length).toBe(1)
    expect(d.blocked.filter((b) => b.code === 'STEP_CAP').length).toBe(2)
    expect(d.nextState.feedbackQueue).toEqual(['shell', 'test_run'])
    state = applyDecision(state, d)
    const d2 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'f3' }),
    })
    expect(d2.reasons.filter((r) => r.type === 'feedback_unlock').length).toBe(1)
    expect(d2.nextState.feedbackQueue).toEqual(['test_run'])
  })

  it('reconciles unmanaged tools out of active set when unmanagedPolicy switches to deny (U-01)', () => {
    const { pool, cfg } = makePool({
      baseTools: ['misc'],
      maxUnlockPerStep: 3,
      unlockCooldownSteps: 0,
    })
    let state = createSessionState('D', 1000)
    const d1 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'd1' }),
    })
    expect(d1.nextState.activeSet!.has('misc')).toBe(true)
    state = applyDecision(state, d1)
    const denyCfg = { ...cfg, unmanagedPolicy: 'deny' as const }
    const d2 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg: denyCfg,
      ctx: ctx({ stepKey: 'd2' }),
    })
    expect(d2.nextState.activeSet!.has('misc')).toBe(false)
    expect(d2.reasons).toContainEqual({ type: 'unmanaged_reconcile', tool: 'misc' })
  })

  it('emits EMPTY_BASE_FALLBACK when base falls back to P_av (A3)', () => {
    const { pool, cfg } = makePool({ baseTools: [], maxBaseTools: 2, allowEmptyBase: false })
    pool.reportAvailability({ toolName: 'a_read', available: false, revision: 1, checkedAt: 't' })
    const state = createSessionState('E', 1000)
    const d = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'e1' }),
    })
    expect(d.warnings).toContain('EMPTY_BASE_FALLBACK')
    expect(d.nextState.baseSet).toEqual(['a_write', 'shell'])
  })
})
