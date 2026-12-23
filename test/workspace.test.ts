import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorkspaceProfile } from '../src/contracts.js'
import { normalizeConfig, type Config } from '../src/config.js'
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
import { WorkspaceManager } from '../src/workspace/manager.js'
import {
  loadWorkspaceStore,
  persistWorkspaceStore,
  profileChecksum,
  resolveStoreDir,
  defaultBaseDir,
  isValidProfile,
  STORE_FILE,
  BACKUP_FILE,
  LOCK_FILE,
} from '../src/workspace/store.js'
import {
  WorkspaceUsageTracker,
  eligibilityForAutoPull,
  nextSuppress,
  hashKey,
  dayKey,
} from '../src/workspace/usage.js'
import type { AuditEvent } from '../src/contracts.js'

const DEFS = [
  { name: 'a1', description: 'a1 tool', parameters: {} },
  { name: 'a2', description: 'a2 tool', parameters: {} },
  { name: 'b1', description: 'b1 tool', parameters: {} },
  { name: 'c1', description: 'c1 tool', parameters: {} },
  { name: 'd1', description: 'd1 tool', parameters: {} },
  { name: 'destructive1', description: 'del', parameters: {} },
  { name: 'manual1', description: 'manual', parameters: {} },
]
function manifests(
  pluginMap: Record<string, string>,
  over: Record<string, Record<string, unknown>> = {},
) {
  return Object.entries(pluginMap).map(([name, plugin]) => ({
    schemaVersion: 1,
    plugin: { id: plugin, version: '1' },
    tool: { name },
    tags: ['read'],
    ...over[name],
  }))
}
const ALL_MANIFESTS = manifests(
  { a1: 'pa', a2: 'pa', b1: 'pb', c1: 'pc', d1: 'pd', destructive1: 'pd' },
  {
    destructive1: { tags: ['write', 'destructive'] },
    manual1: { tags: ['read'], hints: { unlockPolicy: 'manual' } },
  },
)

function makePoolAndCfg(over: Record<string, unknown> = {}): { pool: PoolRegistry; cfg: Config } {
  const cfg = normalizeConfig(over).config
  const pool = new PoolRegistry(cfg, { now: () => 1000 })
  pool.rebuild(DEFS)
  for (const m of ALL_MANIFESTS) pool.declare(m)
  pool.declare({
    schemaVersion: 1,
    plugin: { id: 'pm', version: '1' },
    tool: { name: 'manual1' },
    tags: ['read'],
    hints: { unlockPolicy: 'manual' },
  })
  return { pool, cfg }
}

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

describe('workspace store persistence', () => {
  let dir: string
  beforeEach(async () => {
    dir = join(tmpdir(), `tg-store-${process.pid}-${Math.random().toString(36).slice(2)}`)
    await fs.mkdir(dir, { recursive: true })
  })
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true })
  })
  const profile = (key = 'L:c:/a', rev = 1): WorkspaceProfile => ({
    schemaVersion: 1,
    key,
    roots: [key.slice(2)],
    mode: 'custom',
    scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
    pinned: [{ tool: 'a1', source: 'manual', since: 1 }],
    denied: [],
    suppressed: [],
    suggestions: [],
    autoPull: { mode: 'suggest' },
    revision: rev,
    updatedAt: 1,
  })

  it('resolves store dir from config and DSH_HOME', () => {
    // Use platform join for the expected path: on POSIX, joining a Windows-style DSH_HOME uses "/".
    const underDsh = join('C:\\dsh', 'tool-gateway')
    expect(defaultBaseDir({ DSH_HOME: 'C:\\dsh' } as NodeJS.ProcessEnv)).toBe(underDsh)
    expect(resolveStoreDir('', { DSH_HOME: 'C:\\dsh' } as NodeJS.ProcessEnv)).toBe(underDsh)
    expect(resolveStoreDir('custom', { DSH_HOME: 'C:\\dsh' } as NodeJS.ProcessEnv)).toContain(
      'custom',
    )
    const absDir = process.platform === 'win32' ? 'C:\\abs\\dir' : '/abs/dir'
    expect(resolveStoreDir(absDir)).toBe(absDir)
    expect(defaultBaseDir({} as NodeJS.ProcessEnv)).toContain('.dsh')
  })

  it('persists atomically, loads with checksum, falls back to backup then reset', async () => {
    const fresh = await loadWorkspaceStore(dir)
    expect(fresh).toEqual({ profiles: [], degraded: 'none', existed: false })
    const w = await persistWorkspaceStore(dir, [profile()], 100)
    expect(w.ok).toBe(true)
    const loaded = await loadWorkspaceStore(dir)
    expect(loaded.degraded).toBe('none')
    expect(loaded.profiles).toHaveLength(1)
    // second write creates .bak of previous
    const w2 = await persistWorkspaceStore(dir, [profile('L:c:/b', 2)], 200)
    expect(w2.ok).toBe(true)
    const bak = JSON.parse(await fs.readFile(join(dir, BACKUP_FILE), 'utf8')) as {
      profiles: Array<{ key: string }>
    }
    expect(bak.profiles[0]!.key).toBe('L:c:/a')
    expect(JSON.parse(await fs.readFile(join(dir, STORE_FILE), 'utf8')).profiles[0].key).toBe(
      'L:c:/b',
    )
    // corrupt primary → backup
    await fs.writeFile(join(dir, STORE_FILE), '{broken', 'utf8')
    const fromBak = await loadWorkspaceStore(dir)
    expect(fromBak.degraded).toBe('backup')
    expect(fromBak.profiles[0]!.key).toBe('L:c:/a')
    // corrupt both → reset
    await fs.writeFile(join(dir, BACKUP_FILE), '{"schemaVersion":1,"profiles":[]}', 'utf8')
    const reset = await loadWorkspaceStore(dir)
    expect(reset).toEqual({ profiles: [], degraded: 'reset', existed: true })
    // checksum mismatch → invalid
    await fs.rm(join(dir, BACKUP_FILE))
    const bad = { schemaVersion: 1, updatedAt: 1, profiles: [profile()], checksum: '00' }
    await fs.writeFile(join(dir, STORE_FILE), JSON.stringify(bad), 'utf8')
    expect((await loadWorkspaceStore(dir)).degraded).toBe('reset')
    // valid checksum restores
    const good = {
      schemaVersion: 1,
      updatedAt: 1,
      profiles: [profile()],
      checksum: profileChecksum({ schemaVersion: 1, updatedAt: 1, profiles: [profile()] }),
    }
    await fs.writeFile(join(dir, STORE_FILE), JSON.stringify(good), 'utf8')
    expect((await loadWorkspaceStore(dir)).degraded).toBe('none')
    // schema / profile shape invalid
    await fs.writeFile(join(dir, STORE_FILE), JSON.stringify({ schemaVersion: 2 }), 'utf8')
    expect((await loadWorkspaceStore(dir)).degraded).toBe('reset')
    await fs.writeFile(
      join(dir, STORE_FILE),
      JSON.stringify({
        schemaVersion: 1,
        updatedAt: 1,
        profiles: [{ schemaVersion: 1 }],
        checksum: 'x',
      }),
      'utf8',
    )
    expect((await loadWorkspaceStore(dir)).degraded).toBe('reset')
    // invalid profile variants
    const badProfiles: unknown[] = [
      null,
      { ...profile(), schemaVersion: 2 },
      { ...profile(), key: 'X' },
      { ...profile(), roots: [1] },
      { ...profile(), mode: 'x' },
      { ...profile(), scope: null },
      { ...profile(), scope: { restrict: 'y' } },
      { ...profile(), pinned: [1] },
      { ...profile(), denied: [1] },
      { ...profile(), suppressed: [1] },
      { ...profile(), suggestions: [1] },
      { ...profile(), autoPull: { mode: 'x' } },
      { ...profile(), revision: 0 },
      { ...profile(), updatedAt: 'x' },
    ]
    for (const bp of badProfiles) {
      await fs.writeFile(
        join(dir, STORE_FILE),
        JSON.stringify({ schemaVersion: 1, updatedAt: 1, profiles: [bp], checksum: 'x' }),
        'utf8',
      )
      expect((await loadWorkspaceStore(dir)).degraded).toBe('reset')
    }
  })

  it('serializes concurrent writes and recovers stale locks', async () => {
    const results = await Promise.all([
      persistWorkspaceStore(dir, [profile('L:c:/1')], 1),
      persistWorkspaceStore(dir, [profile('L:c:/2')], 2),
      persistWorkspaceStore(dir, [profile('L:c:/3')], 3),
    ])
    expect(results.every((r) => r.ok)).toBe(true)
    const loaded = await loadWorkspaceStore(dir)
    expect(loaded.profiles[0]!.key).toBe('L:c:/3')
    // stale lock file is reclaimed
    const lockPath = join(dir, LOCK_FILE)
    await fs.writeFile(lockPath, '{"pid":1}', 'utf8')
    const old = new Date(Date.now() - 60_000)
    await fs.utimes(lockPath, old, old)
    const r = await persistWorkspaceStore(dir, [profile('L:c:/4')], 4)
    expect(r.ok).toBe(true)
    expect((await loadWorkspaceStore(dir)).profiles[0]!.key).toBe('L:c:/4')
    expect(await fs.readdir(dir).then((f) => f.includes(LOCK_FILE))).toBe(false)
  })
})

describe('workspace usage / auto-pull', () => {
  const now = Date.UTC(2026, 11, 20, 12)
  const prof: WorkspaceProfile = {
    schemaVersion: 1,
    key: 'L:c:/proj/a',
    roots: ['c:/proj/a'],
    mode: 'custom',
    scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
    pinned: [{ tool: 'a1', source: 'manual', since: 1 }],
    denied: [],
    suppressed: [],
    suggestions: [],
    autoPull: { mode: 'suggest' },
    revision: 1,
    updatedAt: 1,
  }

  it('computes suppression backoff with cap', () => {
    expect(nextSuppress(0, 0, 7).strikes).toBe(1)
    expect(nextSuppress(0, 0, 7).until).toBe(7 * 86_400_000)
    expect(nextSuppress(1, 0, 7).until).toBe(14 * 86_400_000)
    expect(nextSuppress(2, 0, 7).until).toBe(28 * 86_400_000)
    expect(nextSuppress(5, 0, 7).until).toBe(28 * 86_400_000)
    expect(nextSuppress(99, 0, 7).strikes).toBe(8)
  })

  it('gates eligibility for auto pull by managed/policy/tags/scope/pinned/suppressed', () => {
    const { pool, cfg } = makePoolAndCfg()
    const withDestructive: WorkspaceProfile = { ...prof }
    // add manifest for destructive1 as managed (already declared) & manual1
    const view = composeWorkspaceView('w1', prof, 1, pool.current(), cfg)
    expect(eligibilityForAutoPull('c1', view, prof, pool.current(), cfg, now).eligible).toBe(true)
    expect(eligibilityForAutoPull('a1', view, prof, pool.current(), cfg, now).reason).toBe('pinned')
    expect(
      eligibilityForAutoPull('destructive1', view, withDestructive, pool.current(), cfg, now)
        .reason,
    ).toBe('destructive')
    expect(eligibilityForAutoPull('manual1', view, prof, pool.current(), cfg, now).reason).toBe(
      'manual-policy',
    )
    expect(eligibilityForAutoPull('ghost', view, prof, pool.current(), cfg, now).reason).toBe(
      'not-managed',
    )
    const suppressed: WorkspaceProfile = {
      ...prof,
      suppressed: [{ tool: 'c1', until: now + 1000, strikes: 1 }],
    }
    expect(eligibilityForAutoPull('c1', view, suppressed, pool.current(), cfg, now).reason).toBe(
      'suppressed',
    )
    const scoped: WorkspaceProfile = {
      ...prof,
      scope: { restrict: true, allowPlugins: ['pa'], allowTools: [], allowTags: [] },
    }
    const sv = composeWorkspaceView('w1', scoped, 1, pool.current(), cfg)
    expect(eligibilityForAutoPull('c1', sv, scoped, pool.current(), cfg, now).reason).toBe(
      'out-of-scope',
    )
    expect(
      eligibilityForAutoPull('c1', view, prof, pool.current(), { ...cfg, autoUnlock: false }, now)
        .reason,
    ).toBe('auto-disabled')
    const deniedProf: WorkspaceProfile = {
      ...prof,
      denied: [{ tool: 'c1', source: 'manual', since: 1 }],
    }
    const dv = composeWorkspaceView('w1', deniedProf, 1, pool.current(), cfg)
    expect(eligibilityForAutoPull('c1', dv, deniedProf, pool.current(), cfg, now).reason).toBe(
      'out-of-scope',
    )
    pool.reportAvailability({ toolName: 'c1', available: false, revision: 5, checkedAt: 't' })
    expect(eligibilityForAutoPull('c1', view, prof, pool.current(), cfg, now).reason).toBe(
      'unavailable',
    )
    expect(eligibilityForAutoPull('c1', view, prof, pool.current(), cfg, now + 0).eligible).toBe(
      false,
    )
    expect(
      eligibilityForAutoPull('c1', view, { ...prof, mode: 'inherit' }, pool.current(), cfg, now)
        .reason,
    ).toBe('not-managed')
  })

  it('records usage, evaluates suggestions and promotes with rate limit', async () => {
    const dir = join(tmpdir(), `tg-usage-${process.pid}-${Math.random().toString(36).slice(2)}`)
    await fs.mkdir(dir, { recursive: true })
    try {
      const tracker = new WorkspaceUsageTracker(() => dir)
      await tracker.load()
      const { pool, cfg } = makePoolAndCfg({
        workspace: {
          autoPull: { minCalls: 3, minSessions: 2, windowDays: 14, cooldownDays: 7, maxPerWeek: 1 },
        },
      })
      const view = composeWorkspaceView('w1', prof, 1, pool.current(), cfg)
      const wsHash = hashKey(prof.key)
      const otherWsHash = hashKey('L:/other/workspace')
      for (let i = 0; i < 3; i++) tracker.recordUsage(wsHash, 's1', 'c1', now)
      tracker.recordUsage(wsHash, 's2', 'c1', now)
      tracker.recordUsage(wsHash, 's1', 'c1', now)
      // 其他工作空间的使用不得污染本空间窗口与自动拉取统计
      for (let i = 0; i < 10; i++) tracker.recordUsage(otherWsHash, 'x1', 'c1', now)
      const win = tracker.window(now, 14, wsHash)
      expect(win.get('c1')).toEqual({ calls: 5, sessions: 2 })
      expect(tracker.window(now, 14, otherWsHash).get('c1')).toEqual({ calls: 10, sessions: 1 })
      expect(tracker.window(now, 14).get('c1')).toEqual({ calls: 15, sessions: 3 })
      const out = tracker.evaluate(view, prof, pool.current(), cfg, now)
      expect(out.suggestions).toEqual([{ tool: 'c1', calls: 5, sessions: 2 }])
      expect(out.promote).toBeNull()
      const withSugg = WorkspaceUsageTracker.withSuggestion(prof, 'c1', 5, 3, now)
      expect(withSugg.suggestions).toHaveLength(1)
      expect(WorkspaceUsageTracker.withSuggestion(withSugg, 'c1', 9, 9, now)).toBe(withSugg)
      const autoProf: WorkspaceProfile = { ...prof, autoPull: { mode: 'auto' } }
      const outAuto = tracker.evaluate(view, autoProf, pool.current(), cfg, now)
      expect(outAuto.promote).toBe('c1')
      tracker.recordPromotion(autoProf, 'c1', now)
      expect(tracker.promotions7d(hashKey(autoProf.key), now)).toBe(1)
      expect(tracker.promotions7d(hashKey(autoProf.key), now + 8 * 86_400_000)).toBe(0)
      const autoAfter = tracker.evaluate(view, autoProf, pool.current(), cfg, now)
      expect(autoAfter.promote).toBeNull() // maxPerWeek 1 reached
      // off / inherit / non-custom
      expect(
        tracker.evaluate(view, { ...prof, autoPull: { mode: 'off' } }, pool.current(), cfg, now),
      ).toEqual({ suggestions: [], promote: null })
      expect(
        tracker.evaluate(view, { ...prof, mode: 'inherit' }, pool.current(), cfg, now),
      ).toEqual({ suggestions: [], promote: null })
      expect(tracker.evaluate(view, null, pool.current(), cfg, now)).toEqual({
        suggestions: [],
        promote: null,
      })
      expect(
        tracker.evaluate(
          view,
          prof,
          pool.current(),
          {
            ...cfg,
            workspace: { ...cfg.workspace, autoPull: { ...cfg.workspace.autoPull, mode: 'off' } },
          },
          now,
        ),
      ).toEqual({ suggestions: [], promote: null })
      // 未达阈值
      tracker.recordUsage(wsHash, 's9', 'd1', now)
      expect(tracker.window(now, 14, wsHash).get('d1')).toEqual({ calls: 1, sessions: 1 })
      // suggest 模式下已有建议不重复
      const existing = tracker.evaluate(view, withSugg, pool.current(), cfg, now)
      expect(existing.suggestions).toEqual([])

      const adopted = WorkspaceUsageTracker.withAcceptedSuggestion(withSugg, 'c1', now)
      expect(adopted.pinned.at(-1)).toEqual({ tool: 'c1', source: 'adopted', since: now })
      expect(adopted.suggestions).toEqual([])
      expect(WorkspaceUsageTracker.withAcceptedSuggestion(adopted, 'c1', now).pinned).toHaveLength(
        2,
      )
      const dismissed = WorkspaceUsageTracker.withDismissSuggestion(withSugg, 'c1', now, 7)
      expect(dismissed.suppressed[0]).toEqual({
        tool: 'c1',
        until: now + 7 * 86_400_000,
        strikes: 1,
      })
      const dismissed2 = WorkspaceUsageTracker.withDismissSuggestion(
        {
          ...dismissed,
          suppressed: [...dismissed.suppressed, { tool: 'b1', until: now, strikes: 1 }],
        },
        'c1',
        now,
        7,
      )
      expect(dismissed2.suppressed.find((s) => s.tool === 'c1')?.strikes).toBe(2)
      expect(dismissed2.suppressed.find((s) => s.tool === 'b1')).toBeTruthy()
      // flush & reload
      await tracker.flush(now)
      const tracker2 = new WorkspaceUsageTracker(() => dir)
      await tracker2.load()
      expect(tracker2.window(now, 14, wsHash).get('c1')).toEqual({ calls: 5, sessions: 2 })
      expect(tracker2.window(now, 14, otherWsHash).get('c1')).toEqual({ calls: 10, sessions: 1 })
      expect(tracker2.promotions7d(hashKey(autoProf.key), now)).toBe(1)
      expect(dayKey(now)).toBe('2026-12-20')
      // 损坏文件容错
      await fs.writeFile(join(dir, 'workspace-usage.json'), 'not-json', 'utf8')
      const tracker3 = new WorkspaceUsageTracker(() => dir)
      await tracker3.load()
      expect(tracker3.window(now, 14).size).toBe(0)
      // 过期数据裁掉
      await tracker.flush(now + 60 * 86_400_000)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})

describe('WorkspaceManager lifecycle', () => {
  let home: string
  let pool: PoolRegistry
  let cfg: Config
  let cfgRef: Config
  let audits: Array<Omit<AuditEvent, 'ts'>>
  let manager: WorkspaceManager
  let now: number
  let committed: Array<{ key: string; index: string | null; tighten: boolean; hasProfile: boolean }>

  beforeEach(async () => {
    home = join(tmpdir(), `tg-mgr-${process.pid}-${Math.random().toString(36).slice(2)}`)
    await fs.mkdir(home, { recursive: true })
    const made = makePoolAndCfg()
    pool = made.pool
    cfg = made.cfg
    cfgRef = cfg
    audits = []
    committed = []
    now = 1_000_000
    manager = new WorkspaceManager({
      getConfig: () => cfgRef,
      getPool: () => pool.current(),
      now: () => now,
      audit: (e) => audits.push(e),
      onCommitted: (e) =>
        committed.push({
          key: e.key,
          index: e.index,
          tighten: e.tighten,
          hasProfile: e.profile !== null,
        }),
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      homeDir: '/home/me',
    })
    await manager.init()
  })
  afterEach(async () => {
    await fs.rm(home, { recursive: true, force: true })
  })

  it('observes directories, builds stable indexes, and resolves nearest ancestor', async () => {
    const inherit = manager.resolveFact(null, 'none')
    expect(inherit.view.mode).toBe('inherit')
    expect(inherit.resolved).toBeNull()
    expect(inherit.degraded).toBe(true)

    const a = manager.resolveFact('C:\\Work\\ProjA', 'sessionHeader', { sessionId: 's1' })
    expect(a.keyString).toBe('L:c:/work/proja')
    expect(a.index).toBe('w1')
    expect(a.resolved).toEqual({ index: 'w1', mode: 'inherit', source: 'sessionHeader' })
    expect(a.view.mode).toBe('inherit')
    const bad = manager.resolveFact('relative', 'workingDirectory')
    expect(bad.resolved).toBeNull()

    // configure A
    const put = await manager.putWorkspace(
      'w1',
      { mode: 'custom', pinned: ['a1'], denied: ['d1'] },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    expect(put.detail?.mode).toBe('custom')
    expect(put.detail?.revision).toBe(1)
    expect(put.detail?.pinnedCount).toBe(1)
    expect(put.detail?.deniedCount).toBe(1)
    expect(committed).toHaveLength(1)
    expect(committed[0]).toMatchObject({ key: 'L:c:/work/proja', tighten: true, hasProfile: true })
    expect(audits.some((x) => x.kind === 'workspace_profile_changed')).toBe(true)

    // stale If-Match → conflict with currentRevision
    const stale = await manager.putWorkspace('w1', { pinned: ['a2'] }, { ifMatch: 99 })
    expect(stale).toEqual({ ok: false, code: 'GW-E-609', currentRevision: 1 })
    const ok2 = await manager.putWorkspace('w1', { pinned: ['a1', 'a2'] }, { ifMatch: 1 })
    expect(ok2.ok).toBe(true)
    expect(ok2.detail?.revision).toBe(2)
    expect(ok2.detail?.preview.pinnedCount).toBe(2)
    expect(committed.at(-1)?.tighten).toBe(false)

    // a second observed dir sorts after configured
    const b = manager.resolveFact('/srv/projb', 'workingDirectory', { sessionId: 's2' })
    expect(b.index).toBe('w2')
    expect(b.resolved?.mode).toBe('inherit')
    // nearest-ancestor: child of configured A resolves to A's profile
    cfgRef = normalizeConfig({ workspace: { matchMode: 'nearest-ancestor' } }, cfg).config
    manager2Config(cfgRef)
    const child = manager.resolveFact('C:\\Work\\ProjA\\sub\\deep', 'workingDirectory', {
      sessionId: 's3',
    })
    expect(child.keyString).toBe('L:c:/work/proja')
    expect(child.profile?.revision).toBe(2)
    expect(manager.getWorkspace(child.index!)?.tools.length).toBeGreaterThan(0)

    // release sessions drops unconfigured observed keys only
    manager.releaseSession('s1')
    manager.releaseSession('s2')
    manager.releaseSession('s3')
    expect(manager.listWorkspaces().map((w) => w.index)).toEqual(['w1'])
    expect(manager.listWorkspaces()[0]!.sessionCount).toBe(0)
    expect(manager.storeState().index.has('w2')).toBe(false)
    expect(manager.getWorkspace('w9')).toBeNull()
    function manager2Config(next: Config) {
      cfgRef = next
    }
  })

  it('handles preview, limits, delete, suggestions, and persistence failures', async () => {
    manager.resolveFact('C:\\Work\\ProjA', 'workingDirectory', { sessionId: 's1' })
    expect(manager.getWorkspace('w1')?.configured).toBe(false)
    // unconfigured: ifMatch must be 0
    expect(await manager.putWorkspace('w1', {}, { ifMatch: 1 })).toEqual({
      ok: false,
      code: 'GW-E-609',
      currentRevision: 0,
    })
    expect(await manager.putWorkspace('w9', {}, { ifMatch: 0 })).toEqual({
      ok: false,
      code: 'GW-E-612',
    })
    expect(await manager.putWorkspace('w1', { hack: true } as never, { ifMatch: 0 })).toEqual({
      ok: false,
      code: 'GW-E-610',
    })
    const saved = await manager.putWorkspace(
      'w1',
      {
        mode: 'custom',
        pinned: ['a1', 'c1'],
        scope: { restrict: true, allowPlugins: ['pa', 'pc'], allowTools: [], allowTags: [] },
      },
      { ifMatch: 0 },
    )
    expect(saved.ok).toBe(true)

    // preview: add pinned denied conflict and invalid patch
    const pv = manager.previewWorkspace('w1', { pinned: ['a1', 'c1'], denied: ['c1'] })
    expect(pv.ok).toBe(true)
    expect(pv.preview?.conflicts).toContainEqual({ tool: 'c1', code: 'WORKSPACE_PINNED_DENIED' })
    expect(pv.preview?.pinnedCount).toBe(1) // a1 pinned; c1 conflicts
    expect(pv.preview?.deniedCount).toBe(1)
    expect(manager.previewWorkspace('w1', { hack: 1 }).ok).toBe(false)
    expect(manager.previewWorkspace('w9', {}).ok).toBe(false)

    // suggestions: need profile in store with a suggestion
    const st = manager.storeState()
    const prof = st.profiles[0]!
    const withSugg = WorkspaceUsageTracker.withSuggestion(prof, 'c1', 5, 3, now)
    await fs.writeFile(
      join(home, 'tool-gateway', STORE_FILE),
      JSON.stringify({
        schemaVersion: 1,
        updatedAt: now,
        profiles: [withSugg],
        checksum: profileChecksum({ schemaVersion: 1, updatedAt: now, profiles: [withSugg] }),
      }),
      'utf8',
    )
    const m2 = new WorkspaceManager({
      getConfig: () => cfgRef,
      getPool: () => pool.current(),
      now: () => now,
      audit: (e) => audits.push(e),
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    })
    await m2.init()
    expect(m2.listWorkspaces()[0]?.pendingSuggestions).toBe(1)
    expect(await m2.actWorkspaceSuggestion('w1', 'c1', 'accept', { ifMatch: 0 })).toEqual({
      ok: false,
      code: 'GW-E-609',
      currentRevision: 1,
    })
    expect(await m2.actWorkspaceSuggestion('w1', 'nope', 'accept', { ifMatch: 1 })).toEqual({
      ok: false,
      code: 'GW-E-610',
    })
    expect(await m2.actWorkspaceSuggestion('w9', 'c1', 'accept', { ifMatch: 1 })).toEqual({
      ok: false,
      code: 'GW-E-612',
    })
    expect(
      await m2.actWorkspaceSuggestion('w1', 'c1', 'bogus' as 'accept', { ifMatch: 1 }),
    ).toEqual({ ok: false, code: 'GW-E-610' })
    const accepted = await m2.actWorkspaceSuggestion('w1', 'c1', 'accept', { ifMatch: 1 })
    expect(accepted.ok).toBe(true)
    expect(accepted.detail?.revision).toBe(2)
    expect(accepted.detail?.tools.find((t) => t.name === 'c1')?.state).toBe('pinned')

    // delete: wrong If-Match → conflict; right → inherit
    expect(await m2.deleteWorkspace('w1', { ifMatch: 1 })).toEqual({
      ok: false,
      code: 'GW-E-609',
      currentRevision: 2,
    })
    expect(await m2.deleteWorkspace('w9', { ifMatch: 1 })).toEqual({ ok: false, code: 'GW-E-612' })
    const del = await m2.deleteWorkspace('w1', { ifMatch: 2 })
    expect(del.ok).toBe(true)
    expect(del.detail).toBeUndefined()
    expect(m2.listWorkspaces()).toHaveLength(0)
    expect(await m2.deleteWorkspace('w1', { ifMatch: 1 })).toEqual({ ok: false, code: 'GW-E-612' })

    // maxWorkspaces limit
    cfgRef = normalizeConfig({ workspace: { maxWorkspaces: 1 } }, cfg).config
    m2.resolveFact('/srv/p1', 'workingDirectory', { sessionId: 'x1' })
    expect((await m2.putWorkspace('w1', {}, { ifMatch: 0 })).ok).toBe(true)
    m2.resolveFact('/srv/p2', 'workingDirectory', { sessionId: 'x2' })
    expect(await m2.putWorkspace('w2', {}, { ifMatch: 0 })).toEqual({ ok: false, code: 'GW-E-309' })

    // persist failure → GW-E-611, memory unchanged
    const profBefore = m2.storeState().profiles[0]
    // make store path a file so mkdir fails
    const dirPath = join(home, 'tool-gateway')
    await fs.rm(dirPath, { recursive: true, force: true })
    await fs.writeFile(dirPath, 'blocker', 'utf8')
    const failed = await m2.putWorkspace(
      'w1',
      { displayName: 'nope' },
      { ifMatch: profBefore!.revision },
    )
    expect(failed).toEqual({ ok: false, code: 'GW-E-611' })
    expect(m2.storeState().profiles[0]!.displayName).toBe(profBefore!.displayName)
    expect(
      audits.some((a) => a.kind === 'workspace_store_error' && a.reasonCode === 'GW-E-611'),
    ).toBe(true)
  })

  it('recovers degraded store via backup and repairs on next commit', async () => {
    const dir = join(home, 'tool-gateway')
    await fs.mkdir(dir, { recursive: true })
    const p: WorkspaceProfile = {
      schemaVersion: 1,
      key: 'L:c:/work/proja',
      roots: ['c:/work/proja'],
      mode: 'custom',
      scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
      pinned: [{ tool: 'a1', source: 'manual', since: 1 }],
      denied: [],
      suppressed: [],
      suggestions: [],
      autoPull: { mode: 'suggest' },
      revision: 3,
      updatedAt: 1,
    }
    await fs.writeFile(
      join(dir, BACKUP_FILE),
      JSON.stringify({
        schemaVersion: 1,
        updatedAt: 1,
        profiles: [p],
        checksum: profileChecksum({ schemaVersion: 1, updatedAt: 1, profiles: [p] }),
      }),
      'utf8',
    )
    await fs.writeFile(join(dir, STORE_FILE), 'corrupt', 'utf8')
    const m = new WorkspaceManager({
      getConfig: () => cfgRef,
      getPool: () => pool.current(),
      now: () => now,
      audit: (e) => audits.push(e),
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    })
    await m.init()
    expect(m.storeState().degraded).toBe('backup')
    expect(
      audits.some((a) => a.kind === 'workspace_store_recovered' && a.detail?.degraded === 'backup'),
    ).toBe(true)
    const sums = m.listWorkspaces()
    expect(sums).toHaveLength(1)
    expect(sums[0]!.configured).toBe(true)
    m.resetForTest([], 'none')
    expect(m.storeState().profiles).toEqual([])
    // evaluateAutoPull without profile is a no-op
    expect(await m.evaluateAutoPull('L:c:/nope')).toEqual({
      suggestions: 0,
      promoted: null,
      demoted: [],
    })
  })

  it('serializes concurrent init and does not lose writes made while loading', async () => {
    const freshHome = join(
      tmpdir(),
      `tg-mgr-conc-${process.pid}-${Math.random().toString(36).slice(2)}`,
    )
    await fs.mkdir(freshHome, { recursive: true })
    try {
      const m = new WorkspaceManager({
        getConfig: () => cfgRef,
        getPool: () => pool.current(),
        now: () => now,
        audit: (e) => audits.push(e),
        env: { DSH_HOME: freshHome } as NodeJS.ProcessEnv,
      })
      const init1 = m.init()
      const init2 = m.init()
      const obs = m.resolveFact('C:\\Work\\Conc', 'sessionHeader', { sessionId: 's1' })
      expect(obs.index).toBe('w1')
      const put = await m.putWorkspace('w1', { mode: 'custom', pinned: ['a1'] }, { ifMatch: 0 })
      expect(put.ok).toBe(true)
      await Promise.all([init1, init2])
      expect(m.getWorkspace('w1')?.pinnedCount).toBe(1)
      // 重新从磁盘加载，验证写入未被后续 init 覆盖
      const m2 = new WorkspaceManager({
        getConfig: () => cfgRef,
        getPool: () => pool.current(),
        now: () => now,
        audit: (e) => audits.push(e),
        env: { DSH_HOME: freshHome } as NodeJS.ProcessEnv,
      })
      await m2.init()
      m2.resolveFact('C:\\Work\\Conc', 'sessionHeader', { sessionId: 's2' })
      expect(m2.getWorkspace('w1')?.pinnedCount).toBe(1)
    } finally {
      await fs.rm(freshHome, { recursive: true, force: true })
    }
  })

  it('retries a failed usage flush on the next call', async () => {
    const base = join(home, 'usage-retry')
    await fs.mkdir(base, { recursive: true })
    const blocker = join(base, 'blocker')
    await fs.writeFile(blocker, 'x', 'utf8')
    let dir = join(blocker, 'sub') // 父路径是文件 → mkdir 失败
    const usage = new WorkspaceUsageTracker(() => dir)
    usage.recordUsage(hashKey('L:c:/w'), 'sess1', 'a1', now)
    await usage.flush(now)
    const okDir = join(base, 'ok')
    dir = okDir
    await usage.flush(now)
    const saved = JSON.parse(await fs.readFile(join(okDir, 'workspace-usage.json'), 'utf8')) as {
      days: Record<string, unknown>
    }
    expect(Object.keys(saved.days).length).toBeGreaterThan(0)
  })

  it('serializes concurrent workspace mutations sharing one If-Match token (v1.9)', async () => {
    manager.resolveFact('C:\\Work\\Conc2', 'sessionHeader', { sessionId: 's1' })
    const [r1, r2] = await Promise.all([
      manager.putWorkspace('w1', { pinned: ['a1'] }, { ifMatch: 0 }),
      manager.putWorkspace('w1', { pinned: ['a2'] }, { ifMatch: 0 }),
    ])
    expect([r1, r2].filter((r) => r.ok)).toHaveLength(1)
    const loser = [r1, r2].find((r) => !r.ok)
    expect(loser).toMatchObject({ code: 'GW-E-609' })
    expect(manager.getWorkspace('w1')?.revision).toBe(1)
  })

  it('idle-demotes only auto-pinned tools at evaluation time (v1.9 A15)', async () => {
    const r = manager.resolveFact('/srv/auto-ws', 'workingDirectory', { sessionId: 's1' })
    const idx = r.index!
    const keyStr = r.keyString!
    const DAY = 86_400_000
    cfgRef = normalizeConfig(
      {
        workspace: {
          autoPull: { mode: 'auto', minCalls: 2, minSessions: 2, idleDemoteDays: 14 },
        },
      },
      cfg,
    ).config
    const put = await manager.putWorkspace(idx, { mode: 'custom', pinned: ['a1'] }, { ifMatch: 0 })
    expect(put.ok).toBe(true)
    const wsHash = hashKey(keyStr)
    manager.usage.recordUsage(wsHash, 'sess-1', 'c1', now)
    manager.usage.recordUsage(wsHash, 'sess-1', 'c1', now)
    manager.usage.recordUsage(wsHash, 'sess-2', 'c1', now)
    manager.usage.recordUsage(wsHash, 'sess-2', 'c1', now)
    const first = await manager.evaluateAutoPull(keyStr)
    expect(first.promoted).toBe('c1')
    expect(first.demoted).toEqual([])
    let detail = manager.getWorkspace(idx)!
    expect(detail.revision).toBe(2)
    expect(detail.tools.find((t) => t.name === 'c1')?.state).toBe('pinned')
    // 推进 15 天：c1（auto）闲置零调用被降级，a1（manual）保留
    now += 15 * DAY
    const second = await manager.evaluateAutoPull(keyStr)
    expect(second.demoted).toEqual(['c1'])
    expect(second.promoted).toBeNull()
    detail = manager.getWorkspace(idx)!
    expect(detail.revision).toBe(3)
    expect(detail.tools.find((t) => t.name === 'c1')?.state).not.toBe('pinned')
    expect(detail.tools.find((t) => t.name === 'a1')?.state).toBe('pinned')
    expect(audits.some((a) => a.kind === 'auto_pull_demoted' && a.detail?.count === 1)).toBe(true)
    expect(committed.at(-1)).toMatchObject({ key: keyStr, tighten: false, hasProfile: true })
    const third = await manager.evaluateAutoPull(keyStr)
    expect(third.demoted).toEqual([])
  })
})

describe('workspace v1.9 hardening', () => {
  const mkProf = (key = 'L:c:/a', rev = 1): WorkspaceProfile => ({
    schemaVersion: 1,
    key,
    roots: [key.slice(2)],
    mode: 'custom',
    scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
    pinned: [{ tool: 'a1', source: 'manual', since: 1 }],
    denied: [],
    suppressed: [],
    suggestions: [],
    autoPull: { mode: 'suggest' },
    revision: rev,
    updatedAt: 1,
  })

  it('validates scope identifiers and tightening transitions including inherit→custom restrict', () => {
    const { cfg } = makePoolAndCfg()
    expect(validatePatch({ scope: { restrict: true, allowPlugins: ['Bad Plugin'] } }, cfg).ok).toBe(
      false,
    )
    expect(validatePatch({ scope: { restrict: true, allowTags: ['Bad_Tag'] } }, cfg).ok).toBe(false)
    expect(
      validatePatch({ scope: { restrict: true, allowTools: ['a1'] }, pinned: ['BAD TOOL'] }, cfg)
        .ok,
    ).toBe(false)
    const ok = validatePatch(
      {
        scope: { restrict: true, allowPlugins: ['pa'], allowTools: ['a1'], allowTags: ['read'] },
      },
      cfg,
    )
    expect(ok.ok).toBe(true)
    expect(ok.patch?.scope).toEqual({
      restrict: true,
      allowPlugins: ['pa'],
      allowTools: ['a1'],
      allowTags: ['read'],
    })
    const base = mkProf('L:c:/tight')
    const restricted = {
      ...base,
      mode: 'custom' as const,
      scope: { restrict: true, allowPlugins: ['pa'], allowTools: [], allowTags: [] },
    }
    expect(isTightening(null, restricted)).toBe(true)
    expect(isTightening({ ...base, mode: 'inherit' }, restricted)).toBe(true)
    expect(
      isTightening(
        { ...base, mode: 'inherit' },
        {
          ...base,
          mode: 'custom',
          scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
        },
      ),
    ).toBe(false)
    expect(
      isTightening(base, {
        ...base,
        pinned: [...base.pinned, { tool: 'a2', source: 'manual', since: 2 }],
      }),
    ).toBe(false)
  })

  it('bounds store size, profile count, and validates loaded profiles strictly', async () => {
    const dir = join(tmpdir(), `tg-store-v19-${process.pid}-${Math.random().toString(36).slice(2)}`)
    await fs.mkdir(dir, { recursive: true })
    try {
      const good = mkProf()
      expect(await persistWorkspaceStore(dir, [good], 1)).toEqual({ ok: true })
      const bakPayload = {
        schemaVersion: 1 as const,
        updatedAt: 1,
        profiles: [good],
        checksum: profileChecksum({ schemaVersion: 1, updatedAt: 1, profiles: [good] }),
      }
      await fs.writeFile(join(dir, BACKUP_FILE), JSON.stringify(bakPayload), 'utf8')
      // 主文件超 4 MiB：视为损坏候选并回退 .bak
      await fs.writeFile(join(dir, STORE_FILE), 'x'.repeat(4 * 1024 * 1024 + 16), 'utf8')
      const loaded = await loadWorkspaceStore(dir)
      expect(loaded.degraded).toBe('backup')
      expect(loaded.profiles.map((p) => p.key)).toEqual([good.key])

      const tooMany = Array.from({ length: 257 }, (_, i) => mkProf(`L:c:/p${i}`))
      expect(await persistWorkspaceStore(dir, tooMany, 2)).toEqual({
        ok: false,
        reason: 'too-many-profiles',
      })
      const hugeRoot = 'a'.repeat(20000)
      const huge = (i: number): WorkspaceProfile => ({
        ...mkProf(`L:c:/h${i}`),
        roots: Array.from({ length: 16 }, () => hugeRoot),
      })
      const tooBig = Array.from({ length: 17 }, (_, i) => huge(i))
      expect(await persistWorkspaceStore(dir, tooBig, 3)).toEqual({
        ok: false,
        reason: 'store-too-large',
      })

      expect(
        isValidProfile({
          ...good,
          scope: { restrict: false, allowPlugins: ['Bad'], allowTools: [], allowTags: [] },
        }),
      ).toBe(false)
      expect(
        isValidProfile({ ...good, pinned: [{ tool: 'BAD', source: 'manual', since: 1 }] }),
      ).toBe(false)
      expect(
        isValidProfile({
          ...good,
          pinned: Array.from({ length: 4097 }, (_, i) => ({
            tool: `t${i}`,
            source: 'manual',
            since: 1,
          })),
        }),
      ).toBe(false)
      expect(
        isValidProfile({
          ...good,
          denied: Array.from({ length: 4097 }, (_, i) => ({ tool: `t${i}`, source: 'manual' })),
        }),
      ).toBe(false)
      expect(isValidProfile({ ...good, suppressed: [{ tool: 'a1', until: 9, strikes: 9 }] })).toBe(
        false,
      )
      expect(
        isValidProfile({
          ...good,
          suggestions: Array.from({ length: 129 }, (_, i) => ({ tool: `t${i}` })),
        }),
      ).toBe(false)
      expect(
        isValidProfile({ ...good, denied: [{ tool: 'a1', source: 'other' as 'manual' }] }),
      ).toBe(false)
      expect(
        isValidProfile({ ...good, suggestions: [{ tool: 'a1', calls: -1, sessions: 1, at: 1 }] }),
      ).toBe(false)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('fixes usage window off-by-one, 7-day promotion cutoff and idle auto demotion', () => {
    const now = Date.UTC(2026, 11, 20, 12)
    const DAY = 86_400_000
    const tr = new WorkspaceUsageTracker(() => tmpdir())
    const ws = hashKey('L:c:/proj/a')
    tr.recordUsage(ws, 's0', 'old', now - 14 * DAY)
    tr.recordUsage(ws, 's1', 'edge', now - 13 * DAY)
    tr.recordUsage(ws, 's2', 'today', now)
    const win14 = tr.window(now, 14, ws)
    expect(win14.has('old')).toBe(false)
    expect(win14.get('edge')).toEqual({ calls: 1, sessions: 1 })
    expect(win14.get('today')).toEqual({ calls: 1, sessions: 1 })
    expect(tr.window(now, 1, ws).get('edge')).toBeUndefined()
    expect(tr.window(now, 1, ws).get('today')).toEqual({ calls: 1, sessions: 1 })

    const internal = tr as unknown as {
      promotions: Array<{ day: string; tool: string; workspaceKeyHash: string }>
    }
    internal.promotions = [
      { day: dayKey(now - 6 * DAY), tool: 'a1', workspaceKeyHash: ws },
      { day: dayKey(now - 7 * DAY), tool: 'a2', workspaceKeyHash: ws },
    ]
    expect(tr.promotions7d(ws, now)).toBe(1)

    const autoProf: WorkspaceProfile = {
      ...mkProf('L:c:/proj/a'),
      pinned: [
        { tool: 'a1', source: 'manual', since: now - 40 * DAY },
        { tool: 'a2', source: 'auto', since: now - 30 * DAY },
        { tool: 'b1', source: 'auto', since: now - 30 * DAY },
        { tool: 'c1', source: 'auto', since: now - 5 * DAY },
        { tool: 'd1', source: 'adopted', since: now - 40 * DAY },
      ],
    }
    tr.recordUsage(ws, 's3', 'a2', now - 2 * DAY)
    tr.recordUsage(ws, 's4', 'b1', now - 20 * DAY)
    const cfgDemote = normalizeConfig(
      { workspace: { autoPull: { idleDemoteDays: 14 } } },
      makePoolAndCfg().cfg,
    ).config
    expect(tr.idleAutoDemote(autoProf, cfgDemote, now)).toEqual(['b1'])
    expect(
      tr.idleAutoDemote(
        autoProf,
        normalizeConfig({ workspace: { autoPull: { idleDemoteDays: 0 } } }, cfgDemote).config,
        now,
      ),
    ).toEqual([])
    const next = WorkspaceUsageTracker.withIdleDemoted(autoProf, ['b1'], now)
    expect(next.pinned.map((p) => p.tool)).toEqual(['a1', 'a2', 'c1', 'd1'])
    expect(next.revision).toBe(autoProf.revision + 1)
    expect(WorkspaceUsageTracker.withIdleDemoted(autoProf, [], now)).toBe(autoProf)
    expect(WorkspaceUsageTracker.withIdleDemoted(autoProf, ['a1', 'd1'], now)).toBe(autoProf)
  })
})

describe('v1.10 suggestion lifecycle and store hardening', () => {
  const now = Date.UTC(2026, 11, 21, 12)
  const baseProf: WorkspaceProfile = {
    schemaVersion: 1,
    key: 'L:c:/proj/v110',
    roots: ['c:/proj/v110'],
    mode: 'custom',
    scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
    pinned: [],
    denied: [],
    suppressed: [],
    suggestions: [],
    autoPull: { mode: 'suggest' },
    revision: 1,
    updatedAt: 1,
  }

  it('refreshes existing suggestion counts and prunes stale suggestions atomically', () => {
    const { pool, cfg } = makePoolAndCfg({
      workspace: { autoPull: { minCalls: 3, minSessions: 2, windowDays: 14 } },
    })
    const tracker = new WorkspaceUsageTracker(() => tmpdir())
    const wsHash = hashKey(baseProf.key)
    for (let i = 0; i < 4; i += 1) tracker.recordUsage(wsHash, 's1', 'c1', now)
    tracker.recordUsage(wsHash, 's2', 'c1', now)
    const stale = WorkspaceUsageTracker.withSuggestion(baseProf, 'c1', 1, 1, now)
    const view = composeWorkspaceView('w1', baseProf, 1, pool.current(), cfg)
    const out = tracker.evaluate(view, stale, pool.current(), cfg, now)
    expect(out.suggestions).toEqual([])
    expect(out.refreshed).toEqual([{ tool: 'c1', calls: 5, sessions: 2 }])
    expect(out.pruned).toBeUndefined()
    const next = WorkspaceUsageTracker.withSuggestionChanges(
      stale,
      out.suggestions,
      out.refreshed ?? [],
      out.pruned ?? [],
      now,
    )
    expect(next.suggestions[0]).toMatchObject({ tool: 'c1', calls: 5, sessions: 2 })
    expect(next.revision).toBe(stale.revision)
    // 工作空间禁止后建议被剔除
    const deniedProf: WorkspaceProfile = {
      ...stale,
      denied: [{ tool: 'c1', source: 'manual', since: 1 }],
    }
    const dview = composeWorkspaceView('w1', deniedProf, 1, pool.current(), cfg)
    const out2 = tracker.evaluate(dview, stale, pool.current(), cfg, now)
    expect(out2.pruned).toEqual(['c1'])
    expect(out2.refreshed).toBeUndefined()
    const pruned = WorkspaceUsageTracker.withSuggestionChanges(
      stale,
      out2.suggestions,
      out2.refreshed ?? [],
      out2.pruned ?? [],
      now,
    )
    expect(pruned.suggestions).toEqual([])
    // 工具已不在池中的建议同样剔除
    const missing = tracker.evaluate(
      view,
      WorkspaceUsageTracker.withSuggestion(baseProf, 'ghost', 5, 2, now),
      pool.current(),
      cfg,
      now,
    )
    expect(missing.pruned).toEqual(['ghost'])
  })

  it('caps suppressed entries and drops expired suppressions on dismiss', () => {
    const expired = Array.from({ length: 130 }, (_, i) => ({
      tool: `t${i}`,
      until: now - 1,
      strikes: 1,
    }))
    const prof: WorkspaceProfile = {
      ...baseProf,
      suggestions: [{ tool: 'c1', calls: 4, sessions: 2, at: now }],
      suppressed: [...expired, { tool: 'c1', until: now + 1, strikes: 1 }],
    }
    const dismissed = WorkspaceUsageTracker.withDismissSuggestion(prof, 'c1', now, 7)
    expect(dismissed.suppressed).toHaveLength(1)
    expect(dismissed.suppressed[0]).toMatchObject({ tool: 'c1', strikes: 2 })
    expect(dismissed.suggestions).toEqual([])
    const active = Array.from({ length: 520 }, (_, i) => ({
      tool: `a${i}`,
      until: now + 1000,
      strikes: 1,
    }))
    const capped = WorkspaceUsageTracker.withDismissSuggestion(
      { ...baseProf, suppressed: active },
      'zz',
      now,
      7,
    )
    expect(capped.suppressed.length).toBe(512)
    expect(capped.suppressed.at(-1)?.tool).toBe('zz')
  })

  it('rejects symlinked workspace store files', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'tg-store-link-'))
    const outside = await fs.mkdtemp(join(tmpdir(), 'tg-store-outside-'))
    try {
      const w = await persistWorkspaceStore(outside, [baseProf], 100)
      expect(w.ok).toBe(true)
      try {
        await fs.symlink(join(outside, STORE_FILE), join(dir, STORE_FILE), 'file')
      } catch {
        return // Windows 无符号链接权限时跳过
      }
      const loaded = await loadWorkspaceStore(dir)
      expect(loaded).toEqual({ profiles: [], degraded: 'reset', existed: true })
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
      await fs.rm(outside, { recursive: true, force: true })
    }
  })
})

describe('v1.11 workspace observation and detail fixes', () => {
  it('releases the previous observed key on directory switch without leaking session counts or stale indexes', async () => {
    const home = await fs.mkdtemp(join(tmpdir(), 'tg-v111-'))
    try {
      const { pool, cfg } = makePoolAndCfg()
      const manager = new WorkspaceManager({
        getConfig: () => cfg,
        getPool: () => pool.current(),
        now: () => 2000,
        audit: () => {},
        env: { DSH_HOME: home } as NodeJS.ProcessEnv,
        homeDir: '/home/me',
      })
      await manager.init()
      const a = manager.resolveFact('C:\\Work\\A', 'workingDirectory', { sessionId: 's1' })
      expect(a.index).toBe('w1')
      expect(manager.listWorkspaces()).toHaveLength(1)
      expect(manager.listWorkspaces()[0]?.sessionCount).toBe(1)

      const b = manager.resolveFact('C:\\Work\\B', 'workingDirectory', {
        sessionId: 's1',
        previousKey: a.keyString,
      })
      expect(b.keyString).toBe('L:c:/work/b')
      // 旧未配置空间被移除后索引重建，新返回的 index 必须与最新列表一致
      expect(b.index).toBe('w1')
      const list = manager.listWorkspaces()
      expect(list).toHaveLength(1)
      expect(list[0]).toMatchObject({ index: 'w1', configured: false, sessionCount: 1 })

      const none = manager.resolveFact(null, 'none', { sessionId: 's1', previousKey: b.keyString })
      expect(none.resolved).toBeNull()
      expect(manager.listWorkspaces()).toHaveLength(0)
    } finally {
      await fs.rm(home, { recursive: true, force: true })
    }
  })

  it('exposes unlockPolicy on detail tools and excludes explicit baseTools from auto-pull eligibility', () => {
    const { pool, cfg } = makePoolAndCfg({ baseTools: ['a1'] })
    const prof = applyWorkspacePatch(
      null,
      { mode: 'custom' },
      { key: 'L:c:/p', roots: ['c:/p'], now: 1000, defaultAutoPullMode: 'suggest' },
    )
    const view = composeWorkspaceView('w1', prof, 1, pool.current(), cfg)
    const entry = {
      index: 'w1',
      key: prof.key,
      pathTail: 'p',
      displayName: 'p',
      roots: ['c:/p'],
      canonical: 'c:/p',
      kind: 'local' as const,
      configured: true,
    }
    const detail = projectDetail(entry, prof, view, pool.current(), cfg, new Map(), 1)
    expect(detail.tools.find((t) => t.name === 'manual1')?.unlockPolicy).toBe('manual')
    expect(detail.tools.find((t) => t.name === 'a1')?.unlockPolicy).toBe('auto')
    expect(eligibilityForAutoPull('a1', view, prof, pool.current(), cfg, 2000)).toEqual({
      eligible: false,
      reason: 'pinned',
    })
  })
})

describe('v1.12 workspace observation, delete contract and store lock hardening', () => {
  it('removes empty observed entries and returns a deleted summary without phantom workspaces', async () => {
    const home = await fs.mkdtemp(join(tmpdir(), 'tg-v112-'))
    try {
      const { pool, cfg } = makePoolAndCfg()
      const manager = new WorkspaceManager({
        getConfig: () => cfg,
        getPool: () => pool.current(),
        now: () => 3000,
        audit: () => {},
        env: { DSH_HOME: home } as NodeJS.ProcessEnv,
        homeDir: '/home/me',
      })
      await manager.init()
      const a = manager.resolveFact('C:\\Work\\A', 'workingDirectory', { sessionId: 's1' })
      const putA = await manager.putWorkspace(
        a.index,
        { mode: 'custom', displayName: 'Alpha', pinned: ['a1'] },
        { ifMatch: 0 },
      )
      expect(putA.ok).toBe(true)
      // 切到未配置目录 B：A 的观察项为空即移除，但 A 的 profile 仍保留（sessionCount=0）
      const b = manager.resolveFact('C:\\Work\\B', 'workingDirectory', {
        sessionId: 's1',
        previousKey: a.keyString,
      })
      const list1 = manager.listWorkspaces()
      expect(list1).toHaveLength(2)
      expect(list1[0]).toMatchObject({ displayName: 'Alpha', configured: true, sessionCount: 0 })
      expect(list1[1]).toMatchObject({ index: b.index, configured: false, sessionCount: 1 })
      const alpha = list1.find((w) => w.configured)!
      const delA = await manager.deleteWorkspace(alpha.index, {
        ifMatch: manager.getWorkspace(alpha.index)!.revision,
      })
      expect(delA.ok).toBe(true)
      expect(delA.detail).toBeUndefined()
      expect(delA.summary).toMatchObject({
        index: alpha.index,
        displayName: 'Alpha',
        configured: true,
        sessionCount: 0,
      })
      expect(manager.listWorkspaces()).toHaveLength(1)
      // 索引已按剩余目录重建（w1 可能复用给 B），不得残留已删除的 Alpha 配置
      expect(manager.listWorkspaces()[0]).toMatchObject({
        configured: false,
        sessionCount: 1,
      })
      expect(manager.getWorkspace(alpha.index)?.configured ?? false).toBe(false)
      // 配置 B 后结束会话：空观察项移除但配置仍在；删除同样返回摘要且无幽灵条目
      const bIdx = manager.listWorkspaces()[0]!.index
      const putB = await manager.putWorkspace(bIdx, { mode: 'custom' }, { ifMatch: 0 })
      expect(putB.ok).toBe(true)
      manager.releaseSession('s1')
      expect(manager.listWorkspaces()).toHaveLength(1)
      expect(manager.listWorkspaces()[0]).toMatchObject({ configured: true, sessionCount: 0 })
      const delB = await manager.deleteWorkspace(bIdx, {
        ifMatch: manager.getWorkspace(bIdx)!.revision,
      })
      expect(delB.ok).toBe(true)
      expect(delB.summary).toMatchObject({ index: bIdx, configured: true, sessionCount: 0 })
      expect(manager.listWorkspaces()).toHaveLength(0)
    } finally {
      await fs.rm(home, { recursive: true, force: true })
    }
  })

  it('times out lock acquisition without busy-looping when lock path is an unreplaceable directory', async () => {
    const d = await fs.mkdtemp(join(tmpdir(), 'tg-v112-lock-'))
    try {
      const lockPath = join(d, LOCK_FILE)
      await fs.mkdir(lockPath)
      const old = new Date(Date.now() - 60_000)
      await fs.utimes(lockPath, old, old)
      const started = Date.now()
      const p: WorkspaceProfile = {
        schemaVersion: 1,
        key: 'L:c:/lock',
        roots: ['c:/lock'],
        mode: 'custom',
        scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
        pinned: [],
        denied: [],
        suppressed: [],
        suggestions: [],
        autoPull: { mode: 'suggest' },
        revision: 1,
        updatedAt: 1,
      }
      const res = await persistWorkspaceStore(d, [p], 9)
      const elapsed = Date.now() - started
      expect(res).toEqual({ ok: false, reason: 'lock-timeout' })
      expect(elapsed).toBeGreaterThanOrEqual(1000)
      expect(elapsed).toBeLessThan(6000)
      expect((await fs.stat(lockPath)).isDirectory()).toBe(true)
    } finally {
      await fs.rm(d, { recursive: true, force: true })
    }
  })
})
