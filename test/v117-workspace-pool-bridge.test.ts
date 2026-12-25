import { describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { API_BASE, createBridge, WORKSPACES_BASE } from '../src/bridge/routes.js'
import type { GatewayServiceFace } from '../src/bridge/service.js'
import { normalizeBridgeConfig } from '../src/bridge/config.js'

import { normalizeConfig } from '../src/config.js'
import { PoolRegistry } from '../src/pool/pool.js'
import { WorkspaceManager } from '../src/workspace/manager.js'

import {
  createHostWorkspaceSource,
  readHostWorkspaces,
  type HostWorkspaceFact,
} from '../src/host/workspace-source.js'
import { buildPoolGroups, UNOWNED_GROUP_KEY } from '../src/client/pool-groups.js'
import type { PoolEntry } from '../src/client/types.js'

import { makePoolAndCfg } from './helpers/v117-fixture.js'

describe('host workspace source (v1.17)', () => {
  it('projects, sanitizes, dedupes and degrades host workspace records', () => {
    const facts = readHostWorkspaces({
      workspaceRegistry: {
        list: () => [
          null,
          {
            id: 'w1',
            path: 'C:\\Proj\\A',
            title: ' Alpha ',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: 'bad-date',
            sessionIds: ['s1', 's2'],
          },
          { id: 'w1', path: 'C:\\Proj\\B', title: 'dup' },
          { id: '', path: 'C:\\x' },
          { id: 'w2', path: '' },
          { id: 'w3', path: 'C:\\Proj\\C', sessionIds: 'nope' },
          {
            id: 'w4',
            path: ' C:\\Proj\\D ',
            title: 't'.repeat(300),
            sessionIds: Array.from({ length: 100_001 }, (_, i) => i),
          },
        ],
      },
    })
    expect(facts.map((f) => f.id)).toEqual(['w1', 'w3', 'w4'])
    expect(facts[0]).toMatchObject({
      id: 'w1',
      path: 'C:\\Proj\\A',
      title: 'Alpha',
      sessionCount: 2,
      createdAt: '2026-01-01T00:00:00Z',
    })
    expect(facts[0]?.updatedAt).toBeUndefined()
    expect(facts[1]).toMatchObject({ id: 'w3', title: 'C:\\Proj\\C', sessionCount: 0 })
    expect(facts[2]?.title.length).toBe(256)
    expect(facts[2]?.sessionCount).toBe(100_000)
  })

  it('supports direct and host.get registries, and returns empty on failure', () => {
    const registry = { list: () => [{ id: 'a', path: '/x' }] as unknown[] }
    const direct = createHostWorkspaceSource({ workspaceRegistry: registry })
    expect(direct.supported()).toBe(true)
    expect(direct.read()).toHaveLength(1)
    const viaGet = createHostWorkspaceSource({
      get: (n: string) => (n === 'workspaceRegistry' ? registry : undefined),
    })
    expect(viaGet.read()).toHaveLength(1)
    const throwing = Object.defineProperty(
      { get: (n: string) => (n === 'workspaceRegistry' ? registry : undefined) },
      'workspaceRegistry',
      {
        get() {
          throw new Error('not injected')
        },
      },
    )
    expect(createHostWorkspaceSource(throwing).read()).toHaveLength(1)
    expect(
      createHostWorkspaceSource({ get: () => undefined, workspaceRegistry: registry }).read(),
    ).toHaveLength(1)
    expect(
      createHostWorkspaceSource({
        workspaceRegistry: {
          list: () => {
            throw new Error('x')
          },
        },
      }).read(),
    ).toEqual([])
    expect(createHostWorkspaceSource({ workspaceRegistry: { list: () => 'bad' } }).read()).toEqual(
      [],
    )
    expect(
      createHostWorkspaceSource({
        get: () => {
          throw new Error('x')
        },
      }).supported(),
    ).toBe(false)
    expect(createHostWorkspaceSource({}).supported()).toBe(false)
    expect(readHostWorkspaces({ workspaceRegistry: { list: 'not-fn' } })).toEqual([])
  })
})

describe('workspace host sync (v1.17)', () => {
  it('merges host workspaces into unconfigured entries, preserves profiles, and stabilizes revisions', async () => {
    const made = makePoolAndCfg()
    let facts: HostWorkspaceFact[] = [
      {
        id: 'h1',
        path: '/work/host-a',
        title: 'Host A',
        sessionCount: 2,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]
    let supported = true
    const manager = new WorkspaceManager({
      getConfig: () => made.cfg,
      getPool: () => made.pool.current(),
      now: () => 1000,
      audit: () => undefined,
      env: { DSH_HOME: '/tmp/anic-v117-none' } as NodeJS.ProcessEnv,
      homeDir: '/home/me',
      hostWorkspaces: { supported: () => supported, read: () => facts },
    })
    manager.resetForTest([], 'none')
    const list1 = manager.listWorkspaces()
    expect(list1).toHaveLength(1)
    expect(list1[0]).toMatchObject({
      index: 'w1',
      displayName: 'Host A',
      configured: false,
      mode: 'inherit',
      sessionCount: 2,
      hostWorkspace: { id: 'h1', title: 'Host A', sessionCount: 2 },
    })
    expect(manager.hostStatus()).toEqual({ supported: true, synced: 1 })
    const rev = list1[0]?.revision
    expect(manager.listWorkspaces()[0]?.revision).toBe(rev)
    expect(manager.getWorkspace('w1')?.hostWorkspace?.id).toBe('h1')

    // resolveFact on the same path keeps host metadata and uses max(observed, host) sessions.
    const resolved = manager.resolveFact('/work/host-a', 'workingDirectory', { sessionId: 's1' })
    expect(resolved.index).toBe('w1')
    expect(resolved.entry?.hostWorkspace?.id).toBe('h1')
    expect(manager.listWorkspaces()[0]?.sessionCount).toBe(2)

    // Host update propagates on next read.
    facts = [{ id: 'h1', path: '/work/host-a', title: 'Host A2', sessionCount: 3 }]
    const updated = manager.listWorkspaces()
    expect(updated[0]?.displayName).toBe('Host A2')
    expect(updated[0]?.sessionCount).toBe(3)

    // Configuring a host workspace keeps its host metadata; deleting keeps the host entry visible.
    const put = await manager.putWorkspace(
      'w1',
      { mode: 'custom', pinned: ['a1'], denied: ['b1'] },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    const configured = manager.listWorkspaces().find((w) => w.configured)
    expect(configured?.hostWorkspace?.id).toBe('h1')
    const del = await manager.deleteWorkspace(configured!.index, { ifMatch: configured!.revision })
    expect(del.ok).toBe(true)
    const after = manager.listWorkspaces()
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ configured: false, hostWorkspace: { id: 'h1' } })

    // Host disappears: its unconfigured entry is removed; the observed session entry remains (now without host metadata).
    facts = []
    supported = false
    const afterHost = manager.listWorkspaces()
    expect(afterHost).toHaveLength(1)
    expect(afterHost[0]).toMatchObject({ configured: false, sessionCount: 1 })
    expect(afterHost[0]?.hostWorkspace).toBeUndefined()
    expect(manager.hostStatus()).toEqual({ supported: false, synced: 0 })
  })
})

describe('pool plugin groups (v1.17)', () => {
  function entry(over: Partial<PoolEntry> & { name: string }): PoolEntry {
    return {
      name: over.name,
      description: '',
      tags: [],
      pluginId: null,
      state: 'active',
      available: true,
      managed: true,
      tokens: 10,
      ...over,
    } as PoolEntry
  }

  it('groups by pluginId, sorts deterministically and puts unowned last', () => {
    const groups = buildPoolGroups([
      entry({ name: 'z', pluginId: 'zeta' }),
      entry({ name: 'u2', pluginId: '   ' }),
      entry({ name: 'b', pluginId: 'alpha', state: 'denied', available: false, managed: false }),
      entry({ name: 'a', pluginId: 'alpha', state: 'suspended' }),
      entry({ name: 'u1' }),
      entry({ name: 'c', pluginId: 'alpha' }),
    ])
    expect(groups.map((g) => g.key)).toEqual(['alpha', 'zeta', UNOWNED_GROUP_KEY])
    expect(groups[0]?.entries.map((e) => e.name)).toEqual(['a', 'b', 'c'])
    expect(groups[0]).toMatchObject({
      pluginId: 'alpha',
      counts: { active: 1, suspended: 1, denied: 1, absent: 0, manual: 0 },
      availableCount: 2,
      managedCount: 2,
    })
    expect(groups[2]?.pluginId).toBeNull()
    expect(groups[2]?.entries.map((e) => e.name)).toEqual(['u1', 'u2'])
    expect(buildPoolGroups([])).toEqual([])
  })

  it('pool rebuild refreshes inferred ownership on existing unmanaged records', () => {
    const cfg = normalizeConfig({}).config
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild([{ name: 'bash', parameters: {} }])
    expect(pool.current().byName.get('bash')?.pluginId).toBeNull()
    pool.rebuild([{ name: 'bash', parameters: {}, pluginId: 'dsh-tool-bash' }])
    expect(pool.current().byName.get('bash')?.pluginId).toBe('dsh-tool-bash')
    pool.rebuild([{ name: 'bash', parameters: {} }])
    expect(pool.current().byName.get('bash')?.pluginId).toBeNull()
  })
})

describe('bridge v1.17 endpoints', () => {
  class MockReq extends EventEmitter {
    method = 'GET'
    url = '/'
    headers: Record<string, string> = { host: '127.0.0.1:4321' }
    socket: { remoteAddress?: string } = { remoteAddress: '127.0.0.1' }
    resume(): void {}
  }
  class MockRes {
    statusCode = 0
    headers: Record<string, string | string[]> = {}
    chunks: string[] = []
    writableEnded = false
    headersSent = false
    setHeader(key: string, value: string | string[]): void {
      this.headers[key.toLowerCase()] = value
    }
    end(body?: string): void {
      if (body !== undefined) this.chunks.push(body)
      this.writableEnded = true
      this.headersSent = true
    }
    json(): any {
      return JSON.parse(this.chunks.join(''))
    }
  }
  function bridgeFor(service: GatewayServiceFace) {
    return createBridge({
      config: normalizeBridgeConfig({ enabled: true, readRatePerSec: 100, readRateBurst: 100 }),
      getService: () => service,
    })
  }
  async function call(service: GatewayServiceFace, url: string) {
    const req = new MockReq() as unknown as Parameters<ReturnType<typeof bridgeFor>['handle']>[0]
    const res = new MockRes()
    ;(req as unknown as MockReq).url = url
    await bridgeFor(service).handle(req, res as never)
    return res
  }

  const service = {
    listWorkspaces: () => [],
    hostWorkspaceStatus: () => ({ supported: true, synced: 2 }),
    auditQuery: (filter: unknown) => ({
      items: [],
      total: 0,
      offset: 0,
      limit: 50,
      stats: {},
      facets: {},
      echo: filter,
    }),
    auditExport: (format: 'csv' | 'json', filter: unknown) => ({
      format,
      filename: `x.${format}`,
      mime: 'text/plain',
      content: 'ok',
      total: 0,
      exported: 0,
      truncated: false,
      echo: filter,
    }),
  } as unknown as GatewayServiceFace

  it('GET /workspaces returns {workspaces, hostSync}', async () => {
    const res = await call(service, `${WORKSPACES_BASE}`)
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toEqual({ workspaces: [], hostSync: { supported: true, synced: 2 } })
  })

  it('GET /audit/query passes parsed filters and defaults', async () => {
    const res = await call(
      service,
      `${API_BASE}/audit/query?kind=policy&tool=bash&actor=user&workspace=w1&reasonCode=GW-E-1&q=x&since=10&until=20&offset=5&limit=5000&order=asc&bad=1`,
    )
    expect(res.statusCode).toBe(200)
    expect(res.json().data.echo).toEqual({
      kind: 'policy',
      tool: 'bash',
      actor: 'user',
      workspace: 'w1',
      reasonCode: 'GW-E-1',
      q: 'x',
      since: 10,
      until: 20,
      offset: 5,
      limit: 500,
      order: 'asc',
    })
    const plain = await call(service, `${API_BASE}/audit/query`)
    expect(plain.json().data.echo).toMatchObject({ offset: 0, limit: 50, order: 'desc' })
  })

  it('GET /audit/export validates format, strips paging and returns no ETag', async () => {
    const ok = await call(service, `${API_BASE}/audit/export?format=csv&limit=10&offset=3&q=y`)
    expect(ok.statusCode).toBe(200)
    expect(ok.json().data.echo).toEqual({ q: 'y', order: 'desc' })
    expect(ok.headers.etag).toBeUndefined()
    const bad = await call(service, `${API_BASE}/audit/export?format=xml`)
    expect(bad.statusCode).toBe(400)
  })
})
