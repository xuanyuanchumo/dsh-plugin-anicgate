import { describe, expect, it } from 'vitest'
import { normalizeConfig, type Config } from '../src/config.js'
import { PoolRegistry } from '../src/pool/pool.js'
import { resolveBase } from '../src/policy/base.js'
import {
  extractExplicitNames,
  normalizeText,
  scoreCandidates,
  termHit,
} from '../src/policy/keywords.js'
import { applyDecision, decideStep } from '../src/policy/decide.js'
import { createSessionState } from '../src/session/session.js'
import { applyWorkspacePatch, composeWorkspaceView, clearViewCache } from '../src/workspace/view.js'
import type { SessionState, StepContext } from '../src/model/types.js'

const DEFS = [
  { name: 'a_read', description: 'read a file', parameters: {} },
  { name: 'a_write', description: 'write a file', parameters: { type: 'object' } },
  { name: 'shell', description: 'run shell command', parameters: {} },
  { name: 'test_run', description: 'run tests', parameters: {} },
  { name: 'misc', description: 'unmanaged tool', parameters: {} },
]
const MANIFESTS = [
  {
    schemaVersion: 1,
    plugin: { id: 'pa', version: '1' },
    tool: { name: 'a_read' },
    tags: ['read', 'file'],
    keywords: ['readme'],
    hints: { baseCandidate: true },
  },
  {
    schemaVersion: 1,
    plugin: { id: 'pa', version: '1' },
    tool: { name: 'a_write' },
    tags: ['write', 'file'],
    keywords: ['todo'],
  },
  {
    schemaVersion: 1,
    plugin: { id: 'pb', version: '1' },
    tool: { name: 'shell' },
    tags: ['shell'],
    keywords: ['bash'],
  },
  {
    schemaVersion: 1,
    plugin: { id: 'pc', version: '1' },
    tool: { name: 'test_run' },
    tags: ['test'],
    keywords: ['vitest'],
  },
]

function makePool(config: Record<string, unknown> = {}): { pool: PoolRegistry; cfg: Config } {
  const cfg = normalizeConfig(config).config
  const pool = new PoolRegistry(cfg, { now: () => 1000 })
  pool.rebuild(DEFS)
  for (const m of MANIFESTS) pool.declare(m)
  return { pool, cfg }
}

function ctx(over: Partial<StepContext> = {}): StepContext {
  return {
    stepKey: 's1',
    messages: [],
    workspaceFacts: [],
    now: 1000,
    ptc: false,
    workspaceView: null,
    ...over,
  }
}

describe('base / keywords', () => {
  it('resolveBase picks config + hint base candidates, suspends unavailable, truncates', () => {
    const { pool, cfg } = makePool({ maxBaseTools: 1, baseTools: ['shell'] })
    const r = resolveBase(pool.current(), cfg)
    expect(r.baseSet).toEqual(['a_read'])
    expect(r.truncated).toBe(true)
    pool.reportAvailability({ toolName: 'a_read', available: false, revision: 1, checkedAt: 't' })
    const r2 = resolveBase(
      pool.current(),
      normalizeConfig({ maxBaseTools: 1, allowEmptyBase: false }, cfg).config,
    )
    expect(r2.suspended).toEqual(['a_read'])
    expect(r2.baseSet).toEqual(['shell'])
    // allowEmptyBase=false 且候选为空时退化为可用集前 maxBaseTools 个
    const r2b = resolveBase(
      pool.current(),
      normalizeConfig({ maxBaseTools: 1, baseTools: [], allowEmptyBase: false }, cfg).config,
    )
    expect(r2b.baseSet).toEqual(['a_write'])
    pool.reportAvailability({ toolName: 'a_read', available: true, revision: 2, checkedAt: 't' })
    expect(resolveBase(pool.current(), cfg).baseSet).toEqual(['a_read'])
    expect(
      resolveBase(pool.current(), { ...cfg, baseTools: [], maxBaseTools: 0, allowEmptyBase: true })
        .baseSet,
    ).toEqual([])
    expect(
      resolveBase(pool.current(), { ...cfg, maxBaseTools: 0, allowEmptyBase: false }).baseSet,
    ).toEqual([])
  })

  it('normalizes text, terms and explicit names', () => {
    expect(normalizeText('  Hello   WORLD ')).toBe('hello world')
    expect(termHit('please use shell now', 'shell')).toBe(true)
    expect(termHit('shellfish', 'shell')).toBe(false)
    expect(termHit('请使用终端命令', '终端')).toBe(true)
    expect(termHit('x', '')).toBe(false)
    expect(extractExplicitNames(['请使用 shell 和 `test_run`', 'use a_read'])).toEqual(
      expect.arrayContaining(['shell', 'test_run', 'a_read']),
    )
  })

  it('scores candidates by combining signals and explains blocked reasons', () => {
    const { pool, cfg } = makePool()
    const scored = scoreCandidates(pool.current(), cfg, ['todo 文件'], {
      allowed: null,
      denied: new Set(),
      active: new Set(),
      suspended: new Set(),
      workspaceCustom: false,
    })
    const w = scored.candidates.find((c) => c.name === 'a_write')!
    expect(w.signals.map((s) => s.kind)).toEqual(expect.arrayContaining(['tag', 'keyword']))
    expect(w.score).toBe(0.68) // 1 - (1-0.5)(1-0.35) = 0.675，四舍五入到 2 位
    expect(w.eligible).toBe(true)
    expect(w.triggerRank).toBe(1)

    const denied = scoreCandidates(pool.current(), cfg, ['使用 shell'], {
      allowed: new Set(['a_read']),
      denied: new Set(),
      workspaceDenied: new Set(['shell']),
      active: new Set(),
      suspended: new Set(),
      workspaceCustom: true,
    })
    expect(denied.blocked).toEqual([{ name: 'shell', code: 'WORKSPACE_DENIED' }])
    expect(denied.candidates.find((c) => c.name === 'shell')?.eligible).toBe(false)

    // 用户禁用与工作空间禁止同时存在时，USER_DENIED 优先（03 §3.1 顺序）
    const userDenied = scoreCandidates(pool.current(), cfg, ['使用 shell'], {
      allowed: new Set(['a_read']),
      denied: new Set(['shell']),
      workspaceDenied: new Set(['shell']),
      active: new Set(),
      suspended: new Set(),
      workspaceCustom: true,
    })
    expect(userDenied.blocked).toEqual([{ name: 'shell', code: 'USER_DENIED' }])

    const scopeBlocked = scoreCandidates(pool.current(), cfg, ['使用 shell'], {
      allowed: new Set(['a_read']),
      denied: new Set(),
      active: new Set(),
      suspended: new Set(),
      workspaceCustom: true,
    })
    expect(scopeBlocked.blocked).toEqual([{ name: 'shell', code: 'WORKSPACE_SCOPE_BLOCKED' }])

    const unmanaged = scoreCandidates(pool.current(), cfg, ['使用 misc'], {
      allowed: null,
      denied: new Set(),
      active: new Set(),
      suspended: new Set(),
      workspaceCustom: false,
    })
    expect(unmanaged.blocked).toEqual([{ name: 'misc', code: 'UNMANAGED' }])

    const manualPool = new PoolRegistry(cfg, { now: () => 1 })
    manualPool.rebuild(DEFS)
    manualPool.declare({ ...MANIFESTS[2], hints: { unlockPolicy: 'manual' } })
    const manual = scoreCandidates(manualPool.current(), cfg, ['使用 shell'], {
      allowed: null,
      denied: new Set(),
      active: new Set(),
      suspended: new Set(),
      workspaceCustom: false,
    })
    expect(manual.blocked).toEqual([{ name: 'shell', code: 'MANUAL_ONLY' }])
    expect(manual.manualOnly).toEqual(['shell'])

    const disabled = scoreCandidates(
      pool.current(),
      { ...cfg, autoUnlock: false },
      ['使用 shell'],
      {
        allowed: null,
        denied: new Set(),
        active: new Set(),
        suspended: new Set(),
        workspaceCustom: false,
      },
    )
    expect(disabled.blocked[0]?.code).toBe('AUTO_UNLOCK_DISABLED')
    expect(disabled.manualOnly).toEqual(['shell'])
  })
})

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
})
