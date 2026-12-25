import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorkspaceProfile } from '../src/contracts.js'
import { normalizeConfig, type Config } from '../src/config.js'
import { PoolRegistry } from '../src/pool/pool.js'

import { WorkspaceManager } from '../src/workspace/manager.js'
import { profileChecksum, STORE_FILE, BACKUP_FILE } from '../src/workspace/store.js'
import { WorkspaceUsageTracker, hashKey } from '../src/workspace/usage.js'
import type { AuditEvent } from '../src/contracts.js'

import { makePoolAndCfg } from './helpers/workspace-fixture.js'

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
