import { describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorkspaceProfile } from '../src/contracts.js'

import { applyWorkspacePatch, composeWorkspaceView, projectDetail } from '../src/workspace/view.js'
import { WorkspaceManager } from '../src/workspace/manager.js'
import { persistWorkspaceStore, LOCK_FILE } from '../src/workspace/store.js'
import { eligibilityForAutoPull } from '../src/workspace/usage.js'

import { makePoolAndCfg } from './helpers/workspace-fixture.js'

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
