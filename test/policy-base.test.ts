import { describe, expect, it } from 'vitest'
import { normalizeConfig } from '../src/config.js'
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
import type { SessionState } from '../src/model/types.js'

import { DEFS, MANIFESTS, makePool, ctx } from './helpers/policy-fixture.js'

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
