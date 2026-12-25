import { describe, expect, it } from 'vitest'

import { applyDecision, decideStep } from '../src/policy/decide.js'
import { createSessionState } from '../src/session/session.js'
import { clearViewCache } from '../src/workspace/view.js'

import { DEFS, makePool, ctx } from './helpers/policy-fixture.js'

describe('decideStep', () => {
  it('initializes base set then auto-unlocks explicit tool with cooldown and cache hits', () => {
    const { pool, cfg } = makePool({ maxUnlockPerStep: 1, unlockCooldownSteps: 1 })
    clearViewCache()
    let state = createSessionState('A', 1000)
    const d1 = decideStep({
      state,
      pool: pool.current(),
      texts: ['请使用 shell 执行'],
      cfg,
      ctx: ctx({ stepKey: 's1' }),
    })
    expect(d1.nextState.baseSet).toEqual(['a_read'])
    expect([...d1.nextState.activeSet!].sort()).toEqual(['a_read', 'shell'])
    expect(d1.reasons.map((r) => r.type)).toEqual(
      expect.arrayContaining(['session_init', 'auto_unlock']),
    )
    expect(d1.changed).toBe(true)
    expect(d1.diff.added).toEqual(expect.arrayContaining(['a_read', 'shell']))
    expect(d1.nextState.cooldownRemaining).toBe(1)
    state = applyDecision(state, d1)

    // cooldown blocks second unlock, decrements
    const d2 = decideStep({
      state,
      pool: pool.current(),
      texts: ['使用 test_run'],
      cfg,
      ctx: ctx({ stepKey: 's2' }),
    })
    expect(d2.blocked).toContainEqual({ name: 'test_run', code: 'COOLDOWN' })
    expect(d2.nextState.cooldownRemaining).toBe(0)
    expect(d2.nextState.activeSet!.has('test_run')).toBe(false)
    state = applyDecision(state, d2)

    // third step without messages: cache hit path
    const d3 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's3' }),
    })
    expect(d3.changed).toBe(false)
    expect(d3.nextState.cacheHitStreak).toBe(2)
    expect(d3.nextState.cooldownRemaining).toBe(0)
    state = applyDecision(state, d3)

    // 12 A5 [0]：同一 turn:step（stepKey）重复触发必须幂等返回，不递增 steps、不推进缓存命中
    const d4 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's3' }),
    })
    expect(d4.changed).toBe(false)
    expect(d4.nextState).toEqual({})
    expect(d4.warnings).toContain('DUPLICATE_STEP')
    expect(d4.nextFingerprint).toBe(state.appliedFingerprint)
    state = applyDecision(state, d4)
    expect(state.steps).toBe(3)

    // now explicit test_run unlock succeeds after cooldown
    const d5 = decideStep({
      state,
      pool: pool.current(),
      texts: ['使用 test_run'],
      cfg,
      ctx: ctx({ stepKey: 's5' }),
    })
    expect(d5.nextState.activeSet!.has('test_run')).toBe(true)
    expect(d5.nextState.fingerprintChanges).toBeGreaterThan(0)
  })

  it('enforces deny, feedback queue, suspended, unregistered and step caps', () => {
    const { pool, cfg } = makePool({ maxUnlockPerStep: 1, unlockCooldownSteps: 0 })
    let state = createSessionState('A', 1000)
    const d1 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's1' }),
    })
    state = applyDecision(state, d1)
    expect([...state.activeSet]).toEqual(['a_read'])

    // feedback queue unlocks tool
    state.feedbackQueue = ['test_run']
    const d2 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's2' }),
    })
    expect(d2.nextState.activeSet!.has('test_run')).toBe(true)
    expect(d2.reasons.map((r) => r.type)).toContain('feedback_unlock')
    expect(d2.nextState.feedbackQueue).toEqual([])
    state = applyDecision(state, d2)

    // feedback on denied / unregistered / unavailable / step cap
    state.denied.add('shell')
    state.feedbackQueue = ['shell', 'ghost', 'misc']
    const d3 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's3' }),
    })
    expect(d3.blocked).toContainEqual({ name: 'shell', code: 'USER_DENIED' })
    expect(d3.blocked).toContainEqual({ name: 'ghost', code: 'NOT_REGISTERED' })
    expect(d3.blocked).toContainEqual({ name: 'misc', code: 'UNMANAGED' })
    state = applyDecision(state, d3)

    // active set removes denied tool
    expect(state.activeSet.has('shell')).toBe(false)

    // manual deny of active tool
    state.denied.add('test_run')
    const d4 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's4' }),
    })
    expect(d4.nextState.activeSet!.has('test_run')).toBe(false)
    expect(d4.reasons.map((r) => r.type)).toContain('manual_deny')
    state = applyDecision(state, d4)

    // suspended on unavailability
    pool.reportAvailability({ toolName: 'a_read', available: false, revision: 1, checkedAt: 't' })
    const d5 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's5' }),
    })
    expect(d5.nextState.activeSet!.has('a_read')).toBe(false)
    expect(d5.nextState.suspended!.has('a_read')).toBe(true)
    state = applyDecision(state, d5)
    // restore availability → base_restore
    pool.reportAvailability({ toolName: 'a_read', available: true, revision: 2, checkedAt: 't' })
    const d6 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's6' }),
    })
    expect(d6.nextState.activeSet!.has('a_read')).toBe(true)
    expect(d6.reasons.map((r) => r.type)).toContain('base_restore')
    state = applyDecision(state, d6)

    // pool version bump triggers base resolve; unregister removes
    state = { ...state, denied: new Set([...state.denied].filter((n) => n !== 'test_run')) }
    const d7a = decideStep({
      state,
      pool: pool.current(),
      texts: ['使用 test_run'],
      cfg,
      ctx: ctx({ stepKey: 's7a' }),
    })
    expect(d7a.nextState.activeSet!.has('test_run')).toBe(true)
    state = applyDecision(state, d7a)
    pool.rebuild(DEFS.filter((d) => d.name !== 'test_run'))
    const d7 = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 's7' }),
    })
    expect(d7.reasons.map((r) => r.type)).toContain('tool_unregistered')
    expect(d7.nextState.activeSet!.has('test_run')).toBe(false)
  })

  it('honors active token/tool budgets, step cap, ptc relax and filter disabled', () => {
    const { pool, cfg } = makePool({
      maxUnlockPerStep: 1,
      unlockCooldownSteps: 0,
      maxActiveTokens: 600,
      maxActiveTools: 2,
    })
    let state = createSessionState('A', 1000)
    state = applyDecision(
      state,
      decideStep({
        state,
        pool: pool.current(),
        texts: ['使用 shell test_run'],
        cfg,
        ctx: ctx({ stepKey: 's1' }),
      }),
    )
    expect(state.activeSet.has('shell') || state.activeSet.has('test_run')).toBe(true)
    expect([...state.activeSet].length).toBeLessThanOrEqual(2)
    expect(state.cooldownRemaining).toBe(0)

    // step cap: with maxUnlockPerStep 1, a second candidate is STEP_CAP
    const cfg2 = { ...cfg, maxActiveTools: 10 }
    const d = decideStep({
      state,
      pool: pool.current(),
      texts: ['使用 a_write 和 test_run'],
      cfg: cfg2,
      ctx: ctx({ stepKey: 's2' }),
    })
    const codes = d.blocked.map((b) => b.code)
    expect(
      codes.some(
        (c) => c === 'STEP_CAP' || c === 'BLOCKED_BY_TOKEN_BUDGET' || c === 'BLOCKED_BY_MAX_ACTIVE',
      ),
    ).toBe(true)

    // tool budget hard cap
    const tight = { ...cfg, maxActiveTools: 1, maxUnlockPerStep: 3 }
    const s0 = createSessionState('B', 1000)
    const dt = decideStep({
      state: s0,
      pool: pool.current(),
      texts: ['使用 shell'],
      cfg: tight,
      ctx: ctx({ stepKey: 'b1' }),
    })
    expect(dt.blocked).toContainEqual({ name: 'shell', code: 'BLOCKED_BY_MAX_ACTIVE' })
    expect(dt.nextState.overBudget).toBe(false)

    // token budget: tiny budget
    const tiny = { ...cfg, maxActiveTokens: 500, maxActiveTools: 10 }
    const s2 = createSessionState('C', 1000)
    const dTok = decideStep({
      state: s2,
      pool: pool.current(),
      texts: ['使用 shell'],
      cfg: tiny,
      ctx: ctx({ stepKey: 'c1' }),
    })
    expect(
      dTok.blocked.some((b) => b.code === 'BLOCKED_BY_TOKEN_BUDGET') ||
        dTok.nextState.activeSet!.has('shell'),
    ).toBe(true)

    // ptc relax doubles tool budget
    const ptcCfg = {
      ...cfg,
      maxActiveTools: 1,
      maxUnlockPerStep: 3,
      baseTools: ['a_read'],
      maxBaseTools: 1,
    }
    const sP = createSessionState('P', 1000)
    const dP = decideStep({
      state: sP,
      pool: pool.current(),
      texts: ['使用 shell'],
      cfg: ptcCfg,
      ctx: ctx({ stepKey: 'p1', ptc: true }),
    })
    expect(dP.nextState.activeSet!.has('shell')).toBe(true)
    const sP2 = createSessionState('P2', 1000)
    const dP2 = decideStep({
      state: sP2,
      pool: pool.current(),
      texts: ['使用 shell'],
      cfg: ptcCfg,
      ctx: ctx({ stepKey: 'p2', ptc: false }),
    })
    expect(dP2.nextState.activeSet!.has('shell')).toBe(false)

    // filter disabled
    const sF = createSessionState('F', 1000)
    const dF = decideStep({
      state: sF,
      pool: pool.current(),
      texts: ['使用 shell'],
      cfg: { ...cfg, filterEnabled: false },
      ctx: ctx({ stepKey: 'f1' }),
    })
    expect(dF.warnings).toContain('FILTER_DISABLED')
    expect(dF.blocked).toContainEqual({ name: '*', code: 'FILTER_DISABLED' })
  })
})
