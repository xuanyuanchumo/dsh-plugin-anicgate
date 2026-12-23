import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { API_BASE, createBridge, WORKSPACES_BASE } from '../src/bridge/routes.js'
import type { GatewayServiceFace } from '../src/bridge/service.js'
import { normalizeBridgeConfig } from '../src/bridge/config.js'
import { AuditLog, csvSafeCell } from '../src/metrics/audit.js'
import { normalizeConfig } from '../src/config.js'
import { PoolRegistry } from '../src/pool/pool.js'
import { WorkspaceManager } from '../src/workspace/manager.js'
import {
  collectHostToolDefs,
  inferToolPluginId,
  parseHostToolDefs,
  readHostToolDefs,
  resolveAgentPresets,
} from '../src/host/tool-scopes.js'
import {
  createHostWorkspaceSource,
  readHostWorkspaces,
  type HostWorkspaceFact,
} from '../src/host/workspace-source.js'
import { buildPoolGroups, UNOWNED_GROUP_KEY } from '../src/client/pool-groups.js'
import type { PoolEntry } from '../src/client/types.js'

const DEFS = [
  { name: 'a1', description: 'a1 tool', parameters: {} },
  { name: 'a2', description: 'a2 tool', parameters: {} },
  { name: 'b1', description: 'b1 tool', parameters: {} },
]

function makePoolAndCfg(): {
  pool: PoolRegistry
  cfg: ReturnType<typeof normalizeConfig>['config']
} {
  const cfg = normalizeConfig({}).config
  const pool = new PoolRegistry(cfg, { now: () => 1000 })
  pool.rebuild(DEFS)
  pool.declare({
    schemaVersion: 1,
    plugin: { id: 'pa', version: '1' },
    tool: { name: 'a1' },
    tags: ['read'],
  })
  return { pool, cfg }
}

describe('audit query/export (v1.17)', () => {
  function makeLog(over: Partial<{ max: number; retention: number }> = {}) {
    let now = 10_000_000
    const log = new AuditLog({
      now: () => now,
      maxEntries: () => over.max ?? 100,
      retentionDays: () => over.retention ?? 30,
    })
    return {
      log,
      advance: (ms: number) => {
        now += ms
      },
    }
  }

  it('filters by kind prefix, tool/actor/workspace/reasonCode, full text and time range', () => {
    const { log } = makeLog()
    log.push({
      ts: 1000,
      kind: 'policy.plan',
      actor: 'policy',
      tool: 'Bash',
      workspace: 'w1',
      reasonCode: 'GW-I-001',
      detail: { note: 'alpha' },
    })
    log.push({ ts: 2000, kind: 'policy_unlock', actor: 'user', tool: 'read', workspace: 'w2' })
    log.push({
      ts: 3000,
      kind: 'guard.blocked',
      actor: 'guard',
      tool: 'bash',
      workspace: 'w1',
      reasonCode: 'GW-E-500',
    })
    expect(log.query({ kind: 'policy' }).total).toBe(2)
    expect(log.query({ kind: 'POLICY.' }).total).toBe(1)
    expect(log.query({ kind: 'policyx' }).total).toBe(0)
    expect(log.query({ tool: 'bash' }).total).toBe(2)
    expect(log.query({ actor: 'guard' }).items[0]?.kind).toBe('guard.blocked')
    expect(log.query({ workspace: 'W1' }).total).toBe(2)
    expect(log.query({ reasonCode: 'gw-e-500' }).total).toBe(1)
    expect(log.query({ q: 'ALPHA' }).total).toBe(1)
    expect(log.query({ since: 1500, until: 2500 }).total).toBe(1)
    expect(log.query({ since: -1, until: -1 }).total).toBe(0)
    // default desc, asc flips; pagination clamps
    expect(log.query({}).items.map((e) => e.ts)).toEqual([3000, 2000, 1000])
    expect(log.query({ order: 'asc' }).items.map((e) => e.ts)).toEqual([1000, 2000, 3000])
    const page = log.query({ offset: 1, limit: 2 })
    expect(page.total).toBe(3)
    expect(page.items.map((e) => e.ts)).toEqual([2000, 1000])
    expect(page.limit).toBe(2)
    expect(log.query({ limit: 0, offset: -5 }).limit).toBe(1)
    expect(log.query({ limit: 99999 }).limit).toBe(500)
    expect(log.query({ offset: 9_999_999 }).offset).toBe(1_000_000)
  })

  it('returns cloned events, sanitized detail, stats and facets', () => {
    const { log } = makeLog({ max: 2 })
    log.push({
      ts: 1000,
      kind: 'policy.plan',
      actor: 'policy',
      tool: 'bash',
      workspace: 'w1',
      detail: {
        kept: 'x'.repeat(100),
        path: '/secret',
        canonical: 'c',
        key: 'k',
        workspaceKey: 'wk',
        roots: ['/r'],
        raw: 'r',
        bad: { nested: true },
      },
    })
    log.push({ ts: 1001, kind: 'policy.plan', actor: 'policy', tool: 'bash', workspace: 'w1' })
    log.push({
      ts: 1002,
      kind: 'guard.blocked',
      actor: 'guard',
      tool: 'read',
      workspace: 'w2',
      reasonCode: 'GW-E-1',
    })
    const r = log.query({})
    expect(r.stats).toEqual({ stored: 2, matched: 2, dropped: 1, retentionDays: 30, maxEntries: 2 })
    expect(r.facets.kinds.map((f) => f.value)).toEqual(['guard.blocked', 'policy.plan'])
    expect(r.facets.actors.map((f) => f.value)).toEqual(['guard', 'policy'])
    expect(r.facets.workspaces.map((f) => f.value)).toEqual(['w1', 'w2'])
    expect(r.facets.tools.map((f) => f.value)).toEqual(['bash', 'read'])
    expect(r.facets.reasonCodes.map((f) => f.value)).toEqual(['GW-E-1'])
    // Mutating a returned clone must not change the stored ring.
    const item = r.items[0]!
    item.kind = 'mutated'
    item.detail = { hacked: true }
    expect(log.query({}).items[0]?.kind).toBe('guard.blocked')
    // List remains backward-compatible newest-first with kind filter.
    expect(log.list(10).map((e) => e.ts)).toEqual([1002, 1001])
    expect(log.list(10, 'policy').map((e) => e.ts)).toEqual([1001])
  })

  it('drops events older than the retention window and counts them', () => {
    const { log, advance } = makeLog({ retention: 1 })
    log.push({ ts: 0, kind: 'a', actor: 'system' })
    advance(2 * 86_400_000)
    log.push({ ts: 2 * 86_400_000, kind: 'b', actor: 'system' })
    expect(log.query({}).stats.stored).toBe(1)
    expect(log.query({}).stats.dropped).toBe(1)
  })

  it('escapes CSV cells and neutralizes spreadsheet formulas', () => {
    expect(csvSafeCell(null)).toBe('')
    expect(csvSafeCell('plain')).toBe('plain')
    expect(csvSafeCell('a,b')).toBe('"a,b"')
    expect(csvSafeCell('a"b')).toBe('"a""b"')
    expect(csvSafeCell('a\nb')).toBe('"a\nb"')
    expect(csvSafeCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvSafeCell('  =cmd')).toBe("'  =cmd")
    expect(csvSafeCell('+1')).toBe("'+1")
    expect(csvSafeCell('-1')).toBe("'-1")
    expect(csvSafeCell('@x')).toBe("'@x")
    expect(csvSafeCell('\tx')).toBe("'\tx")
    expect(csvSafeCell('a\0b')).toBe('ab')
  })

  it('exports bounded JSON and CSV with metadata and filters', () => {
    const { log } = makeLog()
    for (let i = 0; i < 5; i += 1) {
      log.push({
        ts: 1000 + i,
        kind: i % 2 === 0 ? 'policy.plan' : 'guard.blocked',
        actor: 'policy',
        tool: i === 0 ? '=danger' : 'bash',
        detail: { i },
      })
    }
    const json = log.exportAudit('json', { kind: 'policy' })
    expect(json.format).toBe('json')
    expect(json.filename).toMatch(/^anicgate-audit-\d{8}-\d{6}Z\.json$/u)
    expect(json.mime).toContain('application/json')
    expect(json.total).toBe(3)
    expect(json.exported).toBe(3)
    expect(json.truncated).toBe(false)
    const parsed = JSON.parse(json.content)
    expect(parsed.total).toBe(3)
    expect(parsed.exported).toBe(3)
    expect(parsed.events).toHaveLength(3)
    expect(parsed.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u)

    const csv = log.exportAudit('csv', {})
    expect(csv.format).toBe('csv')
    expect(csv.filename).toMatch(/\.csv$/u)
    expect(csv.mime).toContain('text/csv')
    const lines = csv.content.split('\r\n')
    expect(lines[0]).toBe('ts,time,kind,actor,tool,reasonCode,workspace,detail')
    expect(csv.content).toContain("'=danger")
    expect(lines.at(-1)).toBe('')
    expect(csv.total).toBe(5)

    expect(log.exportAudit('unknown' as never, {}).format).toBe('unknown')
  })

  it('caps exports at 5000 events and flags truncation', () => {
    const { log } = makeLog({ max: 6000 })
    for (let i = 0; i < 5005; i += 1) {
      log.push({ ts: 1000 + i, kind: 'bulk', actor: 'system' })
    }
    const out = log.exportAudit('json', {})
    expect(out.total).toBe(5005)
    expect(out.exported).toBe(5000)
    expect(out.truncated).toBe(true)
    expect(JSON.parse(out.content).truncated).toBe(true)
  })
})

describe('host tool scopes (v1.17)', () => {
  it('v1.19 keeps only explicit pluginId; no built-in static tool-owner mapping remains', () => {
    expect(inferToolPluginId({ name: 'bash', parameters: {} })).toBeNull()
    expect(inferToolPluginId({ name: 'bash', parameters: {}, pluginId: 'custom-plugin' })).toBe(
      'custom-plugin',
    )
    expect(inferToolPluginId({ name: 'bash', parameters: {}, pluginId: '   ' })).toBeNull()
    expect(inferToolPluginId({ name: 'gateway_status', parameters: {} })).toBeNull()
    expect(inferToolPluginId({ name: 'team_task_future', parameters: {} })).toBeNull()
    expect(inferToolPluginId({ name: 'stagehand_new', parameters: {} })).toBeNull()
    expect(inferToolPluginId({ name: 'unknown_tool', parameters: {} })).toBeNull()
    expect(inferToolPluginId({ name: '', parameters: {} })).toBeNull()
  })

  it('parses host tool definitions defensively', () => {
    const defs = parseHostToolDefs([
      null,
      'x',
      { name: 42 },
      {
        name: 'read',
        parameters: { type: 'object' },
        description: 'd',
        tags: ['fs', 7],
        pluginId: ' p1 ',
        deferLoading: true,
        guidance: { text: 'g' },
      },
      { name: 'grep', parameters: {} },
      {
        name: 'glob',
        parameters: {},
        guidance: (names: readonly string[]) => `names:${names.join(',')}`,
      },
      {
        name: 'bash',
        parameters: {},
        guidance: () => {
          throw new Error('boom')
        },
      },
      { name: 'pwsh', parameters: {}, guidance: { value: 1 } },
      { name: 'write', parameters: {}, guidance: 'string-guidance' },
    ])
    expect(defs).toHaveLength(6)
    expect(defs[0]).toMatchObject({
      name: 'read',
      pluginId: 'p1',
      tags: ['fs'],
      deferLoading: true,
      guidance: 'g',
    })
    expect(defs[1]?.pluginId).toBeNull()
    expect(defs[2]?.guidance).toContain('names:read,grep,glob')
    expect(defs[3]?.guidanceUnreadable).toBe(true)
    expect(defs[4]?.guidanceUnreadable).toBe(true)
    expect(defs[5]?.guidance).toBe('string-guidance')
    expect(defs[5]?.pluginId).toBeNull()
  })

  it('merges root, preset scopes and live agents with dedupe and lease disposal', async () => {
    const disposed: string[] = []
    const calls: string[] = []
    const tools = {
      getAll(scope?: unknown) {
        if (scope === undefined) {
          calls.push('root')
          return [
            { name: 'gateway_status', parameters: {} },
            { name: 'bash', parameters: {} },
          ]
        }
        const id = (scope as { tag?: string }).tag
        calls.push(`scope:${id}`)
        if (id === 'broken') throw new Error('TOOL_REGISTRY_UNAVAILABLE')
        if (id === 'agent') return [{ name: 'write', parameters: {}, pluginId: 'dsh-tool-fs' }]
        return [
          { name: 'read', parameters: {} },
          { name: 'bash', parameters: {}, pluginId: 'other' },
        ]
      },
    }
    const result = await collectHostToolDefs({
      tools,
      agentPresets: {
        list: async () => [
          { id: 'p1' },
          { id: 'broken' },
          { id: 'off', broken: 'x' },
          { id: '' },
          null,
        ],
        acquireScope: async (id?: string) => {
          if (id === 'p2') throw new Error('acquire failed')
          return {
            key: { tag: id },
            async [Symbol.asyncDispose]() {
              disposed.push(id ?? '')
            },
          }
        },
      },
      agents: () => [{ tag: 'agent' }],
    })
    expect(result.scopes).toBe(3)
    expect(result.failedScopes).toBe(1)
    expect(result.presetCount).toBe(2)
    expect(disposed).toEqual(['p1', 'broken'])
    expect(result.defs.map((d) => d.name).sort()).toEqual([
      'bash',
      'gateway_status',
      'read',
      'write',
    ])
    // Root's bash wins over the preset duplicate; without explicit/catalog evidence ownership stays null.
    expect(result.defs.find((d) => d.name === 'bash')?.pluginId).toBeNull()
    expect(result.defs.find((d) => d.name === 'read')?.pluginId).toBeNull()
    expect(result.defs.find((d) => d.name === 'write')?.pluginId).toBe('dsh-tool-fs')
    expect(calls).toContain('scope:p1')
  })

  it('degrades gracefully when list/acquire/getAll fail or are absent', async () => {
    const empty = await collectHostToolDefs({})
    expect(empty).toEqual({
      defs: [],
      scopes: 0,
      failedScopes: 0,
      presetCount: 0,
      presetTools: {},
      rootTools: [],
    })

    const thrownRoot = {
      getAll() {
        throw new Error('unavailable')
      },
    }
    const a = await collectHostToolDefs({
      tools: thrownRoot,
      agentPresets: {
        list: async () => {
          throw new Error('x')
        },
        acquireScope: async () => {
          throw new Error('x')
        },
      },
    })
    expect(a).toEqual({
      defs: [],
      scopes: 0,
      failedScopes: 2,
      presetCount: 0,
      presetTools: {},
      rootTools: [],
    })

    const badAcquire = await collectHostToolDefs({
      tools: { getAll: () => [] },
      agentPresets: {
        list: async () => [{ id: 'p1' }],
        acquireScope: async () => ({
          key: null as never,
          [Symbol.asyncDispose]: async () => undefined,
        }),
      },
    })
    expect(badAcquire.failedScopes).toBe(1)
    expect(badAcquire.scopes).toBe(1)

    const noDispose = await collectHostToolDefs({
      tools: { getAll: (scope?: unknown) => (scope ? [{ name: 'read', parameters: {} }] : []) },
      agentPresets: {
        list: async () => [{ id: 'p1' }],
        acquireScope: async () => ({ key: { tag: 'p1' } }) as never,
      },
    })
    expect(noDispose.defs.map((d) => d.name)).toEqual(['read'])

    const throwList = await collectHostToolDefs({
      tools: { getAll: () => [{ name: 'bash', parameters: {} }] },
      agentPresets: {
        list: async () => {
          throw new Error('x')
        },
        acquireScope: async () => ({ key: {}, [Symbol.asyncDispose]: async () => undefined }),
      },
    })
    expect(throwList.defs.map((d) => d.name)).toEqual(['bash'])
    expect(throwList.failedScopes).toBe(1)

    expect(readHostToolDefs(undefined)).toEqual([])
    expect(readHostToolDefs(thrownRoot)).toEqual([])
    expect(readHostToolDefs({ getAll: () => [{ name: 'bash', parameters: {} }] })).toHaveLength(1)
  })

  it('resolves agentPresets from direct property or host.get with validation', () => {
    const direct = {
      list: async () => [],
      acquireScope: async () => ({ key: {}, [Symbol.asyncDispose]: async () => undefined }),
    }
    expect(resolveAgentPresets({ agentPresets: direct })).toBe(direct)
    expect(
      resolveAgentPresets({
        get: (name: string) => (name === 'agentPresets' ? direct : undefined),
      }),
    ).toBe(direct)
    expect(resolveAgentPresets({ agentPresets: { list: () => [] } })).toBeNull()
    // Optional Cordis service properties may throw when un-injected; ctx.get must still resolve.
    const throwing = Object.defineProperty(
      { get: (n: string) => (n === 'agentPresets' ? direct : undefined) },
      'agentPresets',
      {
        get() {
          throw new Error('not injected')
        },
      },
    )
    expect(resolveAgentPresets(throwing)).toBe(direct)
    expect(resolveAgentPresets({ get: () => undefined, agentPresets: direct })).toBe(direct)
    expect(
      resolveAgentPresets({
        get: () => {
          throw new Error('x')
        },
      }),
    ).toBeNull()
    expect(resolveAgentPresets({})).toBeNull()
  })
})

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
