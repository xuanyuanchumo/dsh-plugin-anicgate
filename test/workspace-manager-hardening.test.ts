import { describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorkspaceProfile } from '../src/contracts.js'
import { normalizeConfig } from '../src/config.js'

import { composeWorkspaceView, isTightening, validatePatch } from '../src/workspace/view.js'

import {
  loadWorkspaceStore,
  persistWorkspaceStore,
  profileChecksum,
  isValidProfile,
  STORE_FILE,
  BACKUP_FILE,
} from '../src/workspace/store.js'
import { WorkspaceUsageTracker, hashKey, dayKey } from '../src/workspace/usage.js'

import { makePoolAndCfg } from './helpers/workspace-fixture.js'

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
