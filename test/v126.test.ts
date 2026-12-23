import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, promises as fs, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizeConfig } from '../src/config.js'
import { PoolRegistry, type HostToolDef, type PoolCacheSnapshot } from '../src/pool/pool.js'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'
import { StateStore, STATE_FILE, sessionToSnapshot } from '../src/storage/state-store.js'
import { createSessionState } from '../src/session/session.js'
import { AuditLog } from '../src/metrics/audit.js'
import { computeEtag, securityHeaders, sendOk } from '../src/bridge/http.js'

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
]

const tmpDirs: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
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
    session: { id, header: { cwd: 'C:\\Proj\\V126' } },
    ctx: { tools },
  }
}

function storeOpts(dir: string, now: () => number) {
  return {
    dir,
    now,
    debounceMs: () => 100,
    ttlMs: () => 3_600_000,
    maxSnapshots: () => 16,
  }
}

describe('v1.26 state store performance and integrity', () => {
  it('skips unchanged session snapshots and coalesces concurrent flushes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tg-v126-dedupe-'))
    tmpDirs.push(dir)
    let now = 10_000
    const store = new StateStore(storeOpts(dir, () => now))
    await store.load()
    const st = createSessionState('A1', now)
    st.activeSet.add('readFile')
    const snap = sessionToSnapshot(st, new Map([['readFile', 1]]), now)
    expect(store.putSession(snap)).toBe(true)
    await store.flush()
    expect(store.stats().writes).toBe(1)
    // 仅 updatedAt 变化：内容指纹相同 → 不脏、不触发写盘
    now += 5000
    expect(store.putSession({ ...snap, updatedAt: now })).toBe(false)
    await store.flush()
    expect(store.stats().writes).toBe(1)
    // 内容变化 → 写盘一次，并把上一代主文件轮转为 .bak
    now += 5000
    expect(store.putSession({ ...snap, updatedAt: now, steps: 2 })).toBe(true)
    await store.flush()
    expect(store.stats().writes).toBe(2)
    expect(store.stats().bytes).toBeGreaterThan(0)
    const disk = JSON.parse(await fs.readFile(join(dir, STATE_FILE), 'utf8')) as {
      data: { sessions: Array<{ steps: number }> }
    }
    expect(disk.data.sessions[0]?.steps).toBe(2)
  })

  it('verifies checksum over raw persisted data before sanitizing long audit details', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tg-v126-checksum-'))
    tmpDirs.push(dir)
    const store = new StateStore(storeOpts(dir, () => 20_000))
    await store.load()
    store.setAuditProvider(() => [
      {
        ts: 19_000,
        kind: 'long_detail_event',
        actor: 'system',
        detail: { long: 'x'.repeat(200), count: 7 },
      },
    ])
    store.touch()
    await store.flush()
    const loaded = new StateStore(storeOpts(dir, () => 20_000))
    const res = await loaded.load()
    expect(res.degraded).toBe('none')
    expect(res.loaded).toBe(true)
    const event = loaded.getAudit()[0]
    expect(event?.detail?.long).toBe('x'.repeat(80))
    expect(event?.detail?.count).toBe(7)
  })

  it('cleans stale temp state files on load and keeps fresh ones', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tg-v126-tmp-'))
    tmpDirs.push(dir)
    const stale = join(dir, '.gateway-state.12345.abc123.tmp')
    const fresh = join(dir, '.gateway-state.12345.def456.tmp')
    await fs.writeFile(stale, '{}', 'utf8')
    await fs.writeFile(fresh, '{}', 'utf8')
    const old = new Date(Date.now() - 20 * 60_000)
    await fs.utimes(stale, old, old)
    const store = new StateStore(storeOpts(dir, () => 30_000))
    await store.load()
    await expect(fs.stat(stale)).rejects.toThrow()
    await expect(fs.stat(fresh)).resolves.toBeTruthy()
  })

  it('does not overwrite persisted state when disposed before init loads', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v126-preinit-'))
    tmpDirs.push(home)
    const stateDir = join(home, 'tool-gateway')
    const s1 = new StateStore(storeOpts(stateDir, () => 40_000))
    await s1.load()
    const st = createSessionState('PRE1', 40_000)
    st.steps = 3
    expect(s1.putSession(sessionToSnapshot(st, undefined, 40_000))).toBe(true)
    await s1.flush()
    const core = new GatewayCore({
      config: { workspace: { autoPull: { mode: 'off' } } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      stateDir,
      capabilities: CAPS,
      toolsSource: () => DEFS,
      now: () => 40_000,
    })
    await core.dispose()
    const s2 = new StateStore(storeOpts(stateDir, () => 40_000))
    const res = await s2.load()
    expect(res.sessions).toBe(1)
    expect(s2.getSession('PRE1')?.steps).toBe(3)
  })
})

describe('v1.26 bounded dispose and pool batching', () => {
  it('bounds dispose when usage or state flush hangs', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v126-dispose-'))
    tmpDirs.push(home)
    const core = new GatewayCore({
      config: { workspace: { autoPull: { mode: 'off' } } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      stateDir: join(home, 'tool-gateway'),
      capabilities: CAPS,
      toolsSource: () => DEFS,
      now: () => 50_000,
      disposeBudgetMs: 80,
    })
    core.refreshPoolFromTools()
    await core.init()
    await core.onPreStep(makeAgent('D1'), { messages: [], stepKey: 'd1' })
    vi.spyOn(core, 'flushUsage').mockReturnValue(new Promise<void>(() => {}))
    const started = Date.now()
    await core.dispose()
    const elapsed = Date.now() - started
    expect(elapsed).toBeLessThan(1200)
    expect(core.metrics.counter('dispose_timeout_total')).toBeGreaterThan(0)
    expect(core.metrics.counter('dispose_flush_timeout_total')).toBeGreaterThan(0)
  })

  it('reports availability in one batch refresh and keeps a dynamic unattributed buffer', () => {
    const cfg = normalizeConfig({ maxPoolTools: 0 }).config
    const defs: HostToolDef[] = Array.from({ length: 300 }, (_, i) => ({
      name: `tool_${i}`,
      description: `tool number ${i}`,
      parameters: {},
    }))
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild(defs)
    const before = pool.current().version
    const reports = defs.map((d) => ({
      toolName: d.name,
      available: false,
      revision: 1,
      checkedAt: '2026-12-23T00:00:00.000Z',
    }))
    const dispose = pool.reportAvailabilityBatch(reports)
    const afterBatch = pool.current().version
    expect(afterBatch).toBe(before + 1)
    expect(pool.current().byName.get('tool_0')?.availability?.available).toBe(false)
    dispose()
    expect(pool.current().version).toBe(afterBatch + 1)
    // 未归属可用性缓冲不再因 maxPoolTools=0 退化为 16：40 条中的第 20 条仍可在注册时消费
    const unregistered = Array.from({ length: 40 }, (_, i) => ({
      toolName: `unattributed_tool_${i}`,
      available: false,
      revision: 1,
      checkedAt: '2026-12-23T00:00:00.000Z',
    }))
    pool.reportAvailabilityBatch(unregistered)
    pool.declare({
      schemaVersion: 1,
      plugin: { id: 'late-plugin', version: '1.0.0' },
      tool: { name: 'unattributed_tool_20' },
      tags: ['docs'],
    })
    pool.rebuild([
      ...defs,
      { name: 'unattributed_tool_20', description: 'late registered tool', parameters: {} },
    ])
    expect(pool.current().byName.get('unattributed_tool_20')?.availability?.available).toBe(false)
  })

  it('tolerates malformed persisted pool cache without throwing', () => {
    const pool = new PoolRegistry(normalizeConfig({ maxPoolTools: 0 }).config, { now: () => 1000 })
    expect(() =>
      pool.loadCache({
        synonymsKey: 'x',
        derived: null,
        tokens: 'bad',
      } as unknown as PoolCacheSnapshot),
    ).not.toThrow()
    expect(() => pool.rebuild(DEFS)).not.toThrow()
    expect(pool.current().all.length).toBe(DEFS.length)
  })

  it('restores persisted cache for a 600-tool pool without shrinking it away', () => {
    const defs: HostToolDef[] = Array.from({ length: 600 }, (_, i) => ({
      name: `tool_${i}`,
      description: `Perform operation ${i} on local files`,
      parameters: {},
    }))
    const p1 = new PoolRegistry(normalizeConfig({ maxPoolTools: 0 }).config, { now: () => 1000 })
    p1.rebuild(defs)
    const snap = p1.exportCache()
    expect(snap.derived.length).toBe(600)
    const p2 = new PoolRegistry(normalizeConfig({ maxPoolTools: 0 }).config, { now: () => 2000 })
    p2.loadCache(snap)
    p2.rebuild(defs)
    const after = p2.exportCache()
    expect(after.derived.length).toBe(600)
    expect(p2.current().all.length).toBe(600)
  })
})

describe('v1.26 HTTP and audit hardening', () => {
  it('serializes GET responses once, preserves ETag and adds security headers', () => {
    const data = { ok: true, nested: ['a', 'b'] }
    const headers: Record<string, string> = {}
    let body = ''
    const req = { method: 'GET', headers: {} } as unknown as Parameters<typeof sendOk>[0]
    const res = {
      writableEnded: false,
      headersSent: false,
      setHeader(k: string, v: string) {
        headers[k] = v
      },
      end(b?: string) {
        body = b ?? ''
        this.writableEnded = true
      },
    } as unknown as Parameters<typeof sendOk>[1]
    sendOk(req, res, data)
    expect(headers.etag).toBe(computeEtag(data))
    expect(JSON.parse(body)).toEqual({ ok: true, data })
    expect(headers['content-security-policy']).toContain("default-src 'none'")
    expect(headers['cross-origin-opener-policy']).toBe('same-origin')
    expect(securityHeaders()['x-permitted-cross-domain-policies']).toBe('none')
  })

  it('strips prototype-pollution keys and caps audit detail fields', () => {
    const log = new AuditLog({
      now: () => 1000,
      maxEntries: () => 100,
      retentionDays: () => 7,
    })
    const detail = JSON.parse(
      `{"__proto__":"pollute","constructor":"bad","prototype":"bad","path":"secret","ok":"${'y'.repeat(200)}"}`,
    ) as Record<string, unknown>
    log.push({ kind: 'audit_guard', actor: 'system', detail })
    const ev = log.query({ limit: 10 }).items[0]
    expect(ev?.detail?.ok).toBe('y'.repeat(80))
    expect(ev?.detail && Object.prototype.hasOwnProperty.call(ev.detail, '__proto__')).toBe(false)
    expect(ev?.detail && Object.prototype.hasOwnProperty.call(ev.detail, 'constructor')).toBe(false)
    expect(ev?.detail?.path).toBeUndefined()
    const q1 = log.query({ limit: 10 })
    const q2 = log.query({ limit: 10 })
    expect(q2.facets).toEqual(q1.facets)
  })
})
