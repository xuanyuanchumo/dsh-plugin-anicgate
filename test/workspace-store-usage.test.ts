import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorkspaceProfile } from '../src/contracts.js'

import { composeWorkspaceView } from '../src/workspace/view.js'

import {
  loadWorkspaceStore,
  persistWorkspaceStore,
  profileChecksum,
  resolveStoreDir,
  defaultBaseDir,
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

import { makePoolAndCfg } from './helpers/workspace-fixture.js'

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
