import { describe, expect, it } from 'vitest'

import type { WorkspaceProfile } from '../src/contracts.js'
import { normalizeConfig } from '../src/config.js'
import { PoolRegistry } from '../src/pool/pool.js'
import {
  canonicalizeWorkspacePath,
  makeWorkspaceKey,
  parentCanonical,
  parseWorkspaceKey,
} from '../src/workspace/path.js'
import {
  applyWorkspacePatch,
  composeWorkspaceView,
  isTightening,
  projectDetail,
  projectPreview,
  validatePatch,
  clearViewCache,
} from '../src/workspace/view.js'

import { makePoolAndCfg } from './helpers/workspace-fixture.js'

describe('workspace path', () => {
  it('canonicalizes windows/posix/unc paths with root anchors', () => {
    expect(canonicalizeWorkspacePath('C:\\Proj\\A\\')).toMatchObject({
      canonical: 'c:/proj/a',
      kind: 'local',
    })
    expect(canonicalizeWorkspacePath('C:\\Proj\\..\\..\\..')?.canonical).toBe('c:/')
    expect(canonicalizeWorkspacePath('C:/')?.pathTail).toBe('c:/')
    expect(canonicalizeWorkspacePath('/home/u/proj/../x')?.canonical).toBe('/home/u/x')
    expect(canonicalizeWorkspacePath('/home/u/proj')?.pathTail).toBe('…/u/proj')
    expect(canonicalizeWorkspacePath('/')?.canonical).toBe('/')
    expect(canonicalizeWorkspacePath('//Server/Share/Dir/Sub')?.canonical).toBe(
      '//server/share/dir/sub',
    )
    expect(canonicalizeWorkspacePath('//Server/Share')?.pathTail).toBe('//server/share')
    expect(canonicalizeWorkspacePath('//server')).toBeNull()
    expect(canonicalizeWorkspacePath('~/proj', { homeDir: '/home/me' })?.canonical).toBe(
      '/home/me/proj',
    )
    expect(canonicalizeWorkspacePath('~', { homeDir: 'C:\\Users\\Me' })?.canonical).toBe(
      'c:/users/me',
    )
    expect(canonicalizeWorkspacePath('~/proj')).toBeNull()
    expect(canonicalizeWorkspacePath('relative/path')).toBeNull()
    expect(canonicalizeWorkspacePath('C:foo')).toBeNull()
    expect(canonicalizeWorkspacePath('C:\\bad\0path')).toBeNull()
    expect(canonicalizeWorkspacePath('')).toBeNull()
    expect(canonicalizeWorkspacePath('/A/B', { caseFold: true })?.canonical).toBe('/a/b')
    expect(canonicalizeWorkspacePath('C:\\A\\B', { caseFold: false })?.canonical).toBe('C:/A/B')
    expect(canonicalizeWorkspacePath('C:\\A\\B', { caseFold: false })?.pathTail).toBe('…/A/B')
    expect(canonicalizeWorkspacePath('//SERVER/share/Dir', { caseFold: false })?.canonical).toBe(
      '//SERVER/share/Dir',
    )
    expect(canonicalizeWorkspacePath('/a/./b//c')?.canonical).toBe('/a/b/c')
  })

  it('builds, parses keys and walks parents', () => {
    const c = canonicalizeWorkspacePath('C:\\Proj\\A')!
    const local = makeWorkspaceKey(c)
    expect(local.key).toBe('L:c:/proj/a')
    expect(parseWorkspaceKey(local.key)).toEqual({ kind: 'local', canonical: 'c:/proj/a' })
    const host = makeWorkspaceKey(c, 'h1')
    expect(host.key).toBe('H:h1:c:/proj/a')
    expect(parseWorkspaceKey(host.key)).toEqual({
      kind: 'host',
      hostId: 'h1',
      canonical: 'c:/proj/a',
    })
    expect(parseWorkspaceKey('X:foo')).toBeNull()
    expect(parseWorkspaceKey('H:nope')).toBeNull()
    expect(parentCanonical('c:/proj/a')).toBe('c:/proj')
    expect(parentCanonical('c:/proj')).toBe('c:/')
    expect(parentCanonical('c:/')).toBeNull()
    expect(parentCanonical('/a/b')).toBe('/a')
    expect(parentCanonical('/a')).toBe('/')
    expect(parentCanonical('/')).toBeNull()
    expect(parentCanonical('//h/share/a')).toBe('//h/share')
    expect(parentCanonical('//h/share')).toBeNull()
  })
})

describe('workspace view / patch', () => {
  it('composes views with conflict precedence and previews', () => {
    clearViewCache()
    const { pool, cfg } = makePoolAndCfg({ baseTools: ['a1'], maxActiveTools: 3 })
    pool.reportAvailability({ toolName: 'a2', available: false, revision: 1, checkedAt: 't' })
    const prof = applyWorkspacePatch(
      null,
      {
        mode: 'custom',
        displayName: 'Proj A',
        pinned: ['a1', 'a2', 'b1', 'ghost', 'd1'],
        denied: ['d1'],
        scope: {
          restrict: true,
          allowPlugins: ['pa', 'nope-plugin'],
          allowTools: ['zzz'],
          allowTags: [],
        },
      },
      { key: 'L:c:/proj/a', roots: ['c:/proj/a'], now: 1000, defaultAutoPullMode: 'suggest' },
    )
    expect(prof.revision).toBe(1)
    expect(prof.pinned.map((p) => p.source)).toEqual([
      'manual',
      'manual',
      'manual',
      'manual',
      'manual',
    ])
    const view = composeWorkspaceView('w1', prof, 1, pool.current(), cfg)
    expect(view.conflicts).toEqual(
      expect.arrayContaining([
        { tool: 'a2', code: 'WORKSPACE_PINNED_UNAVAILABLE' },
        { tool: 'b1', code: 'WORKSPACE_PINNED_OUT_OF_SCOPE' },
        { tool: 'ghost', code: 'TOOL_NOT_IN_POOL' },
        { tool: 'd1', code: 'WORKSPACE_PINNED_DENIED' },
      ]),
    )
    expect(view.pinnedEff).toEqual(['a1'])
    expect(view.seed).toEqual(['a1'])
    expect(view.overBudget).toBe(false)
    expect(view.unmatched).toEqual({ plugins: ['nope-plugin'], tools: ['zzz'], tags: [] })
    expect(view.baseExcluded).toEqual([])
    const pv = projectPreview(view)
    expect(pv.pinnedCount).toBe(1)
    expect(pv.deniedCount).toBe(1)
    expect(pv.seedTokens).toBeGreaterThan(0)
    expect(pv.allTokens).toBe(pool.current().totalTokens)
    expect(pv.savedRatio).toBeGreaterThan(0)
    expect(pv.conflicts).toEqual(view.conflicts)
    // same args hit cache
    expect(composeWorkspaceView('w1', prof, 1, pool.current(), cfg)).toBe(view)
    // inherit
    const inherit = composeWorkspaceView(null, null, 2, pool.current(), cfg)
    expect(inherit.mode).toBe('inherit')
    expect(inherit.pinnedEff).toEqual([])
    expect(inherit.seed).toEqual(['a1'])
    expect(inherit.allTokens).toBe(pool.current().totalTokens)
    // empty pool safe
    const emptyPool = new PoolRegistry(cfg, { now: () => 1 }).current()
    const ev = composeWorkspaceView(null, null, 3, emptyPool, cfg)
    expect(ev.savedRatio).toBe(0)
  })

  it('validates patch white-list and limits', () => {
    const cfg = normalizeConfig({ workspace: { maxPinnedTools: 2, maxDeniedTools: 16 } }).config
    expect(validatePatch(null, cfg).ok).toBe(false)
    expect(validatePatch({ hack: 1 }, cfg)).toMatchObject({
      ok: false,
      message: 'patch.hack: unknown field',
    })
    expect(validatePatch({ mode: 'x' }, cfg).ok).toBe(false)
    expect(validatePatch({ displayName: 'x'.repeat(200) }, cfg).ok).toBe(false)
    expect(validatePatch({ scope: 'x' }, cfg).ok).toBe(false)
    expect(
      validatePatch(
        { scope: { restrict: true, allowPlugins: [], allowTools: [], allowTags: [] } },
        cfg,
      ).ok,
    ).toBe(false)
    expect(validatePatch({ scope: { restrict: 'yes' } }, cfg).ok).toBe(false)
    expect(validatePatch({ scope: { allowTools: [1] } }, cfg).ok).toBe(false)
    expect(
      validatePatch({ scope: { allowPlugins: ['p'], allowTools: [], allowTags: [], x: 1 } }, cfg)
        .ok,
    ).toBe(false)
    expect(validatePatch({ pinned: ['a1', 'a2', 'a3'] }, cfg).ok).toBe(false)
    expect(validatePatch({ pinned: ['Bad Name'] }, cfg).ok).toBe(false)
    expect(validatePatch({ denied: 'x' }, cfg).ok).toBe(false)
    expect(validatePatch({ autoPull: { mode: 'x' } }, cfg).ok).toBe(false)
    expect(validatePatch({ autoPull: { x: 1 } }, cfg).ok).toBe(false)
    expect(validatePatch({ clearSuppressed: 'y' }, cfg).ok).toBe(false)
    const ok = validatePatch(
      {
        pinned: ['a1', 'a1'],
        mode: 'custom',
        scope: { restrict: true, allowTags: ['read'] },
        autoPull: { mode: 'auto' },
        clearSuppressed: true,
        displayName: 'X',
      },
      cfg,
    )
    expect(ok.ok).toBe(true)
    expect(ok.patch).toMatchObject({
      pinned: ['a1'],
      mode: 'custom',
      clearSuppressed: true,
      displayName: 'X',
    })
    expect(ok.patch?.scope).toEqual({
      restrict: true,
      allowPlugins: [],
      allowTools: [],
      allowTags: ['read'],
    })
    expect(validatePatch({ autoPull: {} }, cfg).patch?.autoPull).toEqual({})
    expect(validatePatch({ scope: { restrict: false } }, cfg).patch?.scope).toEqual({
      restrict: false,
      allowPlugins: [],
      allowTools: [],
      allowTags: [],
    })
    expect(validatePatch({ scope: { allowTags: ['a', 'b'] } }, cfg).ok).toBe(true)
    expect(validatePatch({ displayName: '' }, cfg).ok).toBe(true)
    expect(validatePatch({ pinned: ['a1'] }, cfg).ok).toBe(true)
    expect(validatePatch(JSON.parse('{"__proto__":1}'), cfg).ok).toBe(false)
    expect(validatePatch({ denied: Array.from({ length: 17 }, (_, i) => `t${i}`) }, cfg).ok).toBe(
      false,
    )
    // v1.25：denied 有效上限 = min(max(config.maxDeniedTools, poolSize), 4096) 动态扩容
    const wide = normalizeConfig({ workspace: { maxDeniedTools: 512 } }).config
    const many = (n: number): string[] => Array.from({ length: n }, (_, i) => `t${i}`)
    expect(validatePatch({ denied: many(220) }, wide).ok).toBe(true)
    expect(validatePatch({ denied: many(512) }, wide).ok).toBe(true)
    expect(validatePatch({ denied: many(513) }, wide).ok).toBe(false)
    // 池规模超过配置值时按池规模动态扩容
    expect(validatePatch({ denied: many(300) }, wide, 300).ok).toBe(true)
    const narrow = normalizeConfig({ workspace: { maxDeniedTools: 32 } }).config
    expect(validatePatch({ denied: many(32) }, narrow).ok).toBe(true)
    expect(validatePatch({ denied: many(33) }, narrow).ok).toBe(false)
    expect(validatePatch({ denied: many(80) }, narrow, 80).ok).toBe(true)
  })

  it('applies patches preserving item sources and schedules tightening semantics', () => {
    const base = applyWorkspacePatch(
      null,
      { mode: 'custom', pinned: ['a1'], denied: ['d1'], autoPull: { mode: 'suggest' } },
      { key: 'L:c:/x', roots: ['c:/x'], now: 10, defaultAutoPullMode: 'suggest' },
    )
    const withSugg: WorkspaceProfile = {
      ...base,
      suggestions: [{ tool: 'c1', calls: 3, sessions: 2, at: 10 }],
      suppressed: [{ tool: 'b1', until: 100, strikes: 1 }],
    }
    const p2 = applyWorkspacePatch(
      withSugg,
      {
        pinned: ['a1', 'b1'],
        denied: ['d1'],
        clearSuppressed: true,
        autoPull: { mode: 'auto' },
        displayName: 'X',
      },
      { key: 'L:c:/x', roots: ['c:/x'], now: 20, defaultAutoPullMode: 'suggest' },
    )
    expect(p2.revision).toBe(2)
    expect(p2.pinned).toEqual([
      { tool: 'a1', source: 'manual', since: 10 },
      { tool: 'b1', source: 'manual', since: 20 },
    ])
    expect(p2.denied).toEqual([{ tool: 'd1', source: 'manual', since: 10 }])
    expect(p2.suppressed).toEqual([])
    expect(p2.autoPull.mode).toBe('auto')
    expect(p2.displayName).toBe('X')
    const p3 = applyWorkspacePatch(
      p2,
      { displayName: '', mode: 'inherit' },
      { key: 'L:c:/x', roots: ['c:/x'], now: 30, defaultAutoPullMode: 'suggest' },
    )
    expect(p3.displayName).toBeUndefined()
    expect(p3.mode).toBe('inherit')

    expect(isTightening(null, p2)).toBe(true)
    expect(isTightening(p2, null)).toBe(true)
    const widened = applyWorkspacePatch(
      p2,
      { pinned: ['a1', 'b1', 'c1'] },
      { key: 'L:c:/x', roots: ['c:/x'], now: 40, defaultAutoPullMode: 'suggest' },
    )
    expect(isTightening(p2, widened)).toBe(false)
    const tightened = applyWorkspacePatch(
      p2,
      { denied: ['d1', 'c1'] },
      { key: 'L:c:/x', roots: ['c:/x'], now: 40, defaultAutoPullMode: 'suggest' },
    )
    expect(isTightening(p2, tightened)).toBe(true)
    const scopedA = applyWorkspacePatch(
      p2,
      { scope: { restrict: true, allowPlugins: ['pa', 'pb'], allowTools: [], allowTags: [] } },
      { key: 'L:c:/x', roots: ['c:/x'], now: 40, defaultAutoPullMode: 'suggest' },
    )
    expect(isTightening(p2, scopedA)).toBe(true)
    const scopedB = applyWorkspacePatch(
      scopedA,
      { scope: { restrict: true, allowPlugins: ['pa'], allowTools: [], allowTags: [] } },
      { key: 'L:c:/x', roots: ['c:/x'], now: 40, defaultAutoPullMode: 'suggest' },
    )
    expect(isTightening(scopedA, scopedB)).toBe(true)
    const scopedC = applyWorkspacePatch(
      scopedB,
      { scope: { restrict: true, allowPlugins: ['pa'], allowTools: ['b1'], allowTags: [] } },
      { key: 'L:c:/x', roots: ['c:/x'], now: 40, defaultAutoPullMode: 'suggest' },
    )
    expect(isTightening(scopedB, scopedC)).toBe(false)
    expect(isTightening(scopedB, { ...scopedB, mode: 'inherit' })).toBe(false)
    expect(
      isTightening(null, {
        ...p2,
        mode: 'inherit',
        denied: [],
        scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
      }),
    ).toBe(false)
    expect(
      isTightening(null, {
        ...p2,
        mode: 'inherit',
        scope: { restrict: true, allowPlugins: [], allowTools: [], allowTags: [] },
      }),
    ).toBe(false)
    expect(
      isTightening(
        {
          ...p2,
          mode: 'custom',
          scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
        },
        {
          ...p2,
          mode: 'custom',
          scope: { restrict: true, allowPlugins: [], allowTools: [], allowTags: [] },
        },
      ),
    ).toBe(true)
    expect(
      isTightening(
        {
          ...p2,
          mode: 'custom',
          scope: { restrict: true, allowPlugins: ['pa'], allowTools: [], allowTags: [] },
        },
        {
          ...p2,
          mode: 'custom',
          scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
        },
      ),
    ).toBe(false)
    expect(
      applyWorkspacePatch(
        null,
        {},
        { key: 'L:c:/y', roots: [], now: 1, defaultAutoPullMode: 'off' },
      ).mode,
    ).toBe('custom')
    expect(
      applyWorkspacePatch(
        null,
        {},
        { key: 'L:c:/y', roots: [], now: 1, defaultAutoPullMode: 'off' },
      ).autoPull.mode,
    ).toBe('off')

    // projectDetail
    const { pool, cfg } = makePoolAndCfg()
    const det = projectDetail(
      {
        index: 'w1',
        key: p2.key,
        pathTail: 'c:/x',
        displayName: 'X',
        roots: ['c:/x'],
        canonical: 'c:/x',
        kind: 'local',
        configured: true,
      },
      { ...p2, suggestions: [{ tool: 'c1', calls: 3, sessions: 2, at: 10 }] },
      composeWorkspaceView('w1', p2, 1, pool.current(), cfg),
      pool.current(),
      cfg,
      new Map([['c1', { calls: 3, sessions: 2 }]]),
      2,
    )
    expect(det.tools.find((t) => t.name === 'a1')?.state).toBe('pinned')
    expect(det.tools.find((t) => t.name === 'd1')?.state).toBe('denied')
    expect(det.tools.find((t) => t.name === 'c1')?.suggestion).toEqual({ calls: 3, sessions: 2 })
    expect(det.tools.find((t) => t.name === 'c1')?.callsInWindow).toBe(3)
    expect(det.tools.find((t) => t.name === 'manual1')?.managed).toBe(true)
    expect(det.autoPull.effective.minCalls).toBe(3)
    expect(det.sessionCount).toBe(2)
    expect(det.preview.pinnedCount).toBe(2)
    // invalid pool tool still listed as unavailable
    pool.reportAvailability({ toolName: 'c1', available: false, revision: 9, checkedAt: 't' })
    const det2 = projectDetail(
      {
        index: 'w1',
        key: p2.key,
        pathTail: 'c:/x',
        displayName: 'X',
        roots: ['c:/x'],
        canonical: 'c:/x',
        kind: 'local',
        configured: true,
      },
      p2,
      composeWorkspaceView('w1', p2, 2, pool.current(), cfg),
      pool.current(),
      cfg,
      new Map(),
      0,
    )
    expect(det2.tools.find((t) => t.name === 'c1')?.available).toBe(false)
  })
})
