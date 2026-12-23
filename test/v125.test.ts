import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, promises as fs, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizeConfig } from '../src/config.js'
import { PoolRegistry, type HostToolDef } from '../src/pool/pool.js'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'
import { StateStore, STATE_FILE, sessionToSnapshot } from '../src/storage/state-store.js'
import { createSessionState } from '../src/session/session.js'
import {
  effectiveDeniedLimit,
  effectivePinnedLimit,
  effectivePoolCapacity,
  effectiveScopeToolsLimit,
  effectiveSessionDeniedLimit,
} from '../src/shared/limits.js'

const CAPS: HostCapabilities = {
  restrict: true,
  guard: true,
  preExecute: true,
  toolsChange: true,
  preStep: false,
  getAll: true,
  schemas: false,
  rootRead: false,
  deferLoading: false,
  tokenCounter: false,
  webServer: false,
  workingDirectory: false,
}

const DEFS: HostToolDef[] = [
  { name: 'gateway_tools', description: 'Discover and activate host tools.', parameters: {} },
  { name: 'readFile', description: 'Read a text file from the workspace', parameters: {} },
  { name: 'listFiles', description: 'List files in a directory', parameters: {} },
  { name: 'webSearch', description: 'Search the web for pages', parameters: {} },
  { name: 'writeFile', description: 'Write content to a file', parameters: {} },
  { name: 'deleteFile', description: 'Delete a file permanently', parameters: {} },
]

const tmpDirs: string[] = []
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeAgent(id: string): AgentLike {
  const tools: ToolsScopeFace = {
    restrict: () => () => {},
    guard: () => () => {},
    on: () => () => {},
    getAll: () => [],
    register: () => () => {},
  }
  return {
    sessionId: id,
    session: { id, header: { cwd: 'C:\\Proj\\V125' } },
    ctx: { tools },
  }
}

describe('v1.25 dynamic capacity helpers', () => {
  it('grows tool-related limits with the observed pool size and keeps hard guards', () => {
    expect(effectivePoolCapacity(0, 300)).toBeNull()
    expect(effectivePoolCapacity(2, 300)).toBe(300)
    expect(effectivePoolCapacity(500, 300)).toBe(500)
    expect(effectivePinnedLimit(32, 300)).toBe(300)
    expect(effectiveDeniedLimit(256, 310)).toBe(310)
    expect(effectiveScopeToolsLimit(300)).toBe(4096)
    expect(effectiveSessionDeniedLimit(66)).toBe(4096)
    expect(effectivePinnedLimit(32, 5000)).toBe(4096)
  })

  it('keeps 300 tools without truncation and expands a positive soft capacity', () => {
    const pool = new PoolRegistry(normalizeConfig({ maxPoolTools: 32 }).config, {
      now: () => 1000,
    })
    const defs: HostToolDef[] = Array.from({ length: 300 }, (_, i) => ({
      name: `tool_${i}`,
      description: `managed tool number ${i} for reading or writing`,
      parameters: { type: 'object' },
    }))
    const snap = pool.rebuild(defs)
    expect(snap.all).toHaveLength(300)
    expect(snap.overflow).toBe(0)
    expect(snap.overflowNames).toEqual([])
    expect(snap.capacity).toBe(300)
    expect(snap.capacityExpanded).toBe(true)
    expect(snap.cache?.capacity).toBeGreaterThanOrEqual(512)
  })

  it('persists and restores pool metadata/token cache through TTL-LRU snapshots', () => {
    const parsed = normalizeConfig({ maxPoolTools: 0 }).config
    const defs: HostToolDef[] = Array.from({ length: 12 }, (_, i) => ({
      name: `mcp_tool_${i}`,
      description: `MCP tool ${i} to search documents and inspect repositories`,
      parameters: { type: 'object', properties: { q: { type: 'string' } } },
    }))
    const p1 = new PoolRegistry(parsed, { now: () => 1000 })
    p1.rebuild(defs)
    const cache = p1.exportCache()
    expect(cache.derived.length).toBe(12)
    expect(cache.tokens.length).toBeGreaterThan(0)
    const p2 = new PoolRegistry(parsed, { now: () => 1000 })
    p2.loadCache(cache)
    const before = p2.cacheStats()
    p2.rebuild(defs)
    const after = p2.cacheStats()
    expect(before.size).toBeGreaterThanOrEqual(12)
    expect(after.hits).toBeGreaterThan(0)
    expect(p2.exportCache().derived.length).toBe(12)
  })
})

describe('v1.25 state store persistence', () => {
  it('writes checksummed state, prunes by TTL, and falls back to .bak on corruption', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tg-v125-store-'))
    tmpDirs.push(dir)
    let now = 10_000
    const opts = () => ({
      dir,
      now: () => now,
      debounceMs: () => 100,
      ttlMs: () => 3_600_000,
      maxSnapshots: () => 16,
    })
    const s1 = new StateStore(opts())
    expect((await s1.load()).loaded).toBe(true)
    const st = createSessionState('A1', now)
    st.activeSet.add('readFile')
    st.denied.add('deleteFile')
    st.steps = 3
    const snap = sessionToSnapshot(st, new Map([['readFile', 2]]), now)
    expect(s1.putSession(snap)).toBe(true)
    s1.setPoolCache({ synonymsKey: 'x', derived: [], tokens: [] })
    await s1.flush()
    // 第二次有效写入生成 .bak
    now += 1000
    expect(s1.putSession({ ...snap, updatedAt: now, steps: 4 })).toBe(true)
    await s1.flush()
    // 损坏主文件 → 回退 .bak（上一版 steps=3）
    await fs.writeFile(join(dir, STATE_FILE), '{broken', 'utf8')
    const s2 = new StateStore(opts())
    const res = await s2.load()
    expect(res.degraded).toBe('backup')
    expect(res.sessions).toBe(1)
    const restored = s2.getSession('A1')
    expect(restored?.steps).toBe(3)
    expect(restored?.activeSet).toContain('readFile')
    expect(restored?.denied).toContain('deleteFile')
    // TTL 过期后加载不恢复
    now += 7_200_000
    const s3 = new StateStore(opts())
    const res3 = await s3.load()
    expect(res3.sessions).toBe(0)
  })
})

describe('v1.25 core persistence lifecycle', () => {
  it('restores session state and audit across dispose/restart and exposes persistence status', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v125-core-'))
    tmpDirs.push(home)
    const stateDir = join(home, 'tool-gateway')
    const make = (): GatewayCore =>
      new GatewayCore({
        config: { maxPoolTools: 0, workspace: { autoPull: { mode: 'off' } } },
        env: { DSH_HOME: home } as NodeJS.ProcessEnv,
        stateDir,
        capabilities: CAPS,
        toolsSource: () => DEFS,
        now: () => 50_000,
      })
    const core1 = make()
    core1.refreshPoolFromTools()
    await core1.init()
    const ag1 = makeAgent('S1')
    await core1.onPreStep(ag1, { messages: [], stepKey: 's1' })
    expect(core1.unlock('S1', 'webSearch').ok).toBe(true)
    expect(core1.deny('S1', 'deleteFile').ok).toBe(true)
    expect(core1.sessionState('S1')!.activeSet.has('webSearch')).toBe(true)
    await core1.dispose()
    const st1 = core1.status().gateway.persistence
    expect(st1?.configured).toBe(true)
    expect(st1?.enabled).toBe(true)

    const core2 = make()
    core2.refreshPoolFromTools()
    await core2.init()
    const status2 = core2.status()
    expect(status2.gateway.persistence?.loaded).toBe(true)
    expect(status2.gateway.persistence?.snapshots).toBeGreaterThanOrEqual(1)
    expect(status2.pool.capacity).toBeNull()
    const ag2 = makeAgent('S1')
    await core2.onPreStep(ag2, { messages: [], stepKey: 's2' })
    const restored = core2.sessionState('S1')!
    expect(restored.steps).toBe(2)
    expect(restored.activeSet.has('webSearch')).toBe(true)
    expect(restored.denied.has('deleteFile')).toBe(true)
    const sessionRow = core2.status('S1').sessions[0]
    expect(sessionRow?.restored).toBe(true)
    const audit = core2.auditQuery({ limit: 50 })
    expect(audit.items.some((e) => e.kind === 'session_restored')).toBe(true)
    await core2.dispose()
  })
})
