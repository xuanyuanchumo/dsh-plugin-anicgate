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
  // v1.20：默认策略已改为 progressive；既有策略用例显式测试传统 pass-through 语义
  const cfg = normalizeConfig({
    unmanagedPolicy: 'pass-through',
    admissionPolicy: 'legacy-cap',
    ...config,
  }).config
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
  it('resolveBase picks explicit config order first, then hinted candidates, suspends unavailable, truncates', () => {
    const { pool, cfg } = makePool({ maxBaseTools: 1, baseTools: ['shell'] })
    // v1.8：显式 config.baseTools 按配置顺序优先于 hint 候选
    const r = resolveBase(pool.current(), cfg)
    expect(r.baseSet).toEqual(['shell'])
    expect(r.truncated).toBe(true)
    expect(r.fallbackUsed).toBe(false)
    pool.reportAvailability({ toolName: 'a_read', available: false, revision: 1, checkedAt: 't' })
    const r2 = resolveBase(
      pool.current(),
      normalizeConfig({ maxBaseTools: 2, allowEmptyBase: false }, cfg).config,
    )
    expect(r2.suspended).toEqual(['a_read'])
    expect(r2.baseSet).toEqual(['shell'])
    // allowEmptyBase=false 且候选全部不可用时退化为可用集前 maxBaseTools 个（P_av fallback）
    const r2b = resolveBase(
      pool.current(),
      normalizeConfig({ maxBaseTools: 1, baseTools: [], allowEmptyBase: false }, cfg).config,
    )
    expect(r2b.baseSet).toEqual(['a_write'])
    expect(r2b.fallbackUsed).toBe(true)
    pool.reportAvailability({ toolName: 'a_read', available: true, revision: 2, checkedAt: 't' })
    expect(
      resolveBase(pool.current(), normalizeConfig({ maxBaseTools: 2, baseTools: [] }, cfg).config)
        .baseSet,
    ).toEqual(['a_read'])
    expect(
      resolveBase(pool.current(), { ...cfg, baseTools: [], maxBaseTools: 0, allowEmptyBase: true })
        .baseSet,
    ).toEqual([])
    expect(
      resolveBase(pool.current(), { ...cfg, maxBaseTools: 0, allowEmptyBase: false }).baseSet,
    ).toEqual([])
  })

  it('resolveBase excludes destructive/manual/unmanaged hints and orders hinted by pluginId then name', () => {
    const cfg = normalizeConfig({ baseTools: ['misc'], maxBaseTools: 10 }).config
    const defs = ['z_tool', 'b_tool', 'a_tool', 'd_tool', 'm_tool', 'u_tool', 'misc'].map((n) => ({
      name: n,
      description: n,
      parameters: {},
    }))
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild(defs)
    pool.declare({
      schemaVersion: 1,
      plugin: { id: 'p2', version: '1' },
      tool: { name: 'z_tool' },
      tags: ['x'],
      hints: { baseCandidate: true },
    })
    pool.declare({
      schemaVersion: 1,
      plugin: { id: 'p1', version: '1' },
      tool: { name: 'b_tool' },
      tags: ['x'],
      hints: { baseCandidate: true },
    })
    pool.declare({
      schemaVersion: 1,
      plugin: { id: 'p1', version: '1' },
      tool: { name: 'a_tool' },
      tags: ['x'],
      hints: { baseCandidate: true },
    })
    pool.declare({
      schemaVersion: 1,
      plugin: { id: 'p0', version: '1' },
      tool: { name: 'd_tool' },
      tags: ['destructive'],
      hints: { baseCandidate: true },
    })
    pool.declare({
      schemaVersion: 1,
      plugin: { id: 'p0', version: '1' },
      tool: { name: 'm_tool' },
      tags: ['x'],
      hints: { baseCandidate: true, unlockPolicy: 'manual' },
    })
    const r = resolveBase(pool.current(), cfg)
    // 显式 baseTools 含未纳管工具 misc 且在首位；hint 中 destructive / manual / 未纳管(u_tool) 均被排除
    expect(r.baseSet).toEqual(['misc', 'a_tool', 'b_tool', 'z_tool'])
    expect(r.baseSet).not.toContain('u_tool')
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

describe('v1.11 PTC effective budget semantics', () => {
  it('evaluates overBudget against the relaxed budget instead of nominal maxActiveTools', () => {
    clearViewCache()
    const { pool, cfg } = makePool({
      baseTools: ['a_read'],
      maxActiveTools: 3,
      maxActiveTokens: 50000,
      maxUnlockPerStep: 1,
      unlockCooldownSteps: 0,
      ptcPolicy: 'relax',
      workspace: { autoPull: { mode: 'off' } },
    })
    const prof = applyWorkspacePatch(
      null,
      { mode: 'custom', pinned: ['a_write', 'shell', 'test_run'] },
      { key: 'L:c:/proj/ptc', roots: ['c:/proj/ptc'], now: 1000, defaultAutoPullMode: 'suggest' },
    )
    const view = composeWorkspaceView('w1', prof, 1, pool.current(), cfg)
    expect(view.overBudget).toBe(true)
    const state: SessionState = {
      ...createSessionState('P', 1000),
      workspaceKey: prof.key,
      pinnedSnapshot: ['a_write', 'shell', 'test_run'],
      workspaceOverBudget: view.overBudget,
    }
    const relaxed = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'ptc-relax', ptc: true, workspaceView: view }),
    })
    expect(relaxed.nextState.activeSet?.size).toBe(4)
    expect(relaxed.nextState.overBudget).toBe(false)
    const nominal = decideStep({
      state,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'ptc-native', ptc: false, workspaceView: view }),
    })
    expect(nominal.nextState.activeSet?.size).toBe(4)
    expect(nominal.nextState.overBudget).toBe(true)
  })
})

describe('v1.13 denied reconciliation on tool registration changes', () => {
  it('purges denied names for unregistered tools on pool version change but keeps registered tools (v1.25)', () => {
    const { pool, cfg } = makePool({ maxPoolTools: 3, maxBaseTools: 1 })
    const snap = pool.current()
    expect(snap.overflow).toBe(0)
    expect(snap.all.length).toBeGreaterThan(3)
    const victim = snap.names[0]!
    const kept = snap.names[1]!
    const initial: SessionState = {
      ...createSessionState('D', 1000),
      denied: new Set([victim, kept]),
    }
    const d1 = decideStep({
      state: initial,
      pool: snap,
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'd1', now: 1000 }),
    })
    const s1 = applyDecision(initial, d1)
    expect(s1.denied.has(victim)).toBe(true)
    expect(s1.denied.has(kept)).toBe(true)

    pool.rebuild(DEFS.filter((d) => d.name !== victim))
    const d2 = decideStep({
      state: s1,
      pool: pool.current(),
      texts: [],
      cfg,
      ctx: ctx({ stepKey: 'd2', now: 1001 }),
    })
    const s2 = applyDecision(s1, d2)
    expect(s2.denied.has(victim)).toBe(false)
    expect(s2.denied.has(kept)).toBe(true)

    pool.rebuild(DEFS)
    const d3 = decideStep({
      state: s2,
      pool: pool.current(),
      texts: [victim],
      cfg,
      ctx: ctx({ stepKey: 'd3', now: 1002 }),
    })
    const s3 = applyDecision(s2, d3)
    expect(s3.denied.has(victim)).toBe(false)
    expect(s3.denied.has(kept)).toBe(true)
  })
})
