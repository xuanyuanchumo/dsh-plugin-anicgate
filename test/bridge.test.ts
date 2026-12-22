import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import {
  API_BASE,
  WORKSPACES_BASE,
  bridgeRoutes,
  createBridge,
  registerBridge,
  type BridgeConfig,
  type WebRoute,
  type WebServerFace,
} from '../src/bridge/routes.js'
import { normalizeBridgeConfig } from '../src/bridge/config.js'
import { mountBridge } from '../src/bridge/mount.js'
import { computeEtag, ifNoneMatch, parseIfMatch } from '../src/bridge/http.js'
import type {
  GatewayServiceFace,
  WorkspaceDetail,
  WorkspaceSummary,
} from '../src/bridge/service.js'

class MockReq extends EventEmitter {
  method = 'GET'
  url = '/'
  headers: Record<string, string> = {}
  socket: { remoteAddress?: string; encrypted?: boolean } = { remoteAddress: '127.0.0.1' }
  resumeCount = 0
  resume(): void {
    this.resumeCount += 1
  }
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

  get text(): string {
    return this.chunks.join('')
  }

  json(): any {
    return JSON.parse(this.text)
  }
}

const BASE_CFG: BridgeConfig = {
  enabled: true,
  maxBodyBytes: 262144,
  timeoutMs: 60000,
  writeRatePerSec: 100,
  writeRateBurst: 100,
  readRatePerSec: 100,
  readRateBurst: 100,
}

function summary(rev: number): WorkspaceSummary {
  return {
    index: 'w1',
    displayName: 'proj-a',
    pathTail: 'project-a',
    configured: true,
    mode: 'custom',
    revision: rev,
    sessionCount: 1,
    pinnedCount: 1,
    deniedCount: 0,
    pendingSuggestions: 0,
  }
}

function detail(rev: number): WorkspaceDetail {
  return {
    ...summary(rev),
    tools: [],
    scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
    autoPull: {
      mode: 'suggest',
      effective: { minCalls: 3, minSessions: 2, windowDays: 14, cooldownDays: 7, maxPerWeek: 3 },
    },
    preview: {
      pinnedCount: 1,
      deniedCount: 0,
      eligibleCount: 2,
      seedTokens: 100,
      allTokens: 1000,
      savedRatio: 0.9,
      conflicts: [],
    },
  }
}

function makeService(overrides: Partial<GatewayServiceFace> & Record<string, unknown> = {}) {
  const calls: string[] = []
  const state = {
    revision: 3,
    cfg: { enabled: true, maxActiveTools: 60 } as Record<string, unknown>,
    detail: detail(2),
    deleted: false,
  }
  const svc: GatewayServiceFace & Record<string, unknown> = {
    apiVersion: '1.19.0',
    status(agentId?: string) {
      calls.push(`status:${agentId ?? ''}`)
      return {
        gateway: { version: '1.19.0', apiVersion: '1.19.0' },
        pool: { total: 6 },
        sessions: [{ index: 's1', startedAt: 1, steps: 2, activeCount: 1 }],
        session: agentId === 'agent-1' ? { index: 's1', activeSet: ['c1'] } : null,
      }
    },
    explain(agentId: string, tool: string) {
      calls.push(`explain:${agentId}:${tool}`)
      return {
        tool,
        inPool: true,
        managed: true,
        baseCandidate: false,
        state: 'absent',
        nextStepHint: 'hint',
      }
    },
    unlock(agentId: string | undefined, tool: string) {
      calls.push(`unlock:${agentId ?? ''}:${tool}`)
      return tool === 'blocked' ? { ok: false, code: 'GW-E-307' } : { ok: true, activeSetSize: 2 }
    },
    deny(_agentId: string | undefined, tool: string) {
      calls.push(`deny:${tool}`)
      return { ok: true, activeSetSize: 1 }
    },
    undeny(_agentId: string | undefined, tool: string) {
      calls.push(`undeny:${tool}`)
      return { ok: true, activeSetSize: 1 }
    },
    listWorkspaces() {
      return [summary(state.detail.revision)]
    },
    getWorkspace(index: string) {
      return index === 'w1' && !state.deleted ? state.detail : null
    },
    async putWorkspace(index: string, patch, opts) {
      calls.push(`putWorkspace:${index}:${opts.ifMatch}`)
      if (index !== 'w1') return { ok: false, code: 'GW-E-612' }
      if (opts.ifMatch !== state.detail.revision)
        return { ok: false, code: 'GW-E-609', currentRevision: state.detail.revision }
      const mode = (patch as { mode?: 'inherit' | 'custom' }).mode ?? state.detail.mode
      state.detail = { ...state.detail, mode, revision: state.detail.revision + 1 }
      return { ok: true, detail: state.detail }
    },
    async deleteWorkspace(index: string, opts) {
      calls.push(`deleteWorkspace:${index}:${opts.ifMatch}`)
      if (index !== 'w1') return { ok: false, code: 'GW-E-612' }
      if (opts.ifMatch !== state.detail.revision)
        return { ok: false, code: 'GW-E-609', currentRevision: state.detail.revision }
      state.deleted = true
      return {
        ok: true,
        detail: { ...detail(0), configured: false, mode: 'inherit', pinnedCount: 0 },
      }
    },
    async actWorkspaceSuggestion(index: string, toolName: string, action, opts) {
      calls.push(`suggest:${index}:${toolName}:${action}:${opts.ifMatch}`)
      if (index !== 'w1') return { ok: false, code: 'GW-E-612' }
      if (opts.ifMatch !== state.detail.revision) return { ok: false, code: 'GW-E-609' }
      if (toolName === 'nope') return { ok: false, code: 'GW-E-610' }
      state.detail = { ...state.detail, revision: state.detail.revision + 1 }
      return { ok: true, detail: state.detail }
    },
    agentIdOfSessionIndex(index: string) {
      return index === 's1' ? 'agent-1' : null
    },
    poolEntries(agentId?: string) {
      calls.push(`pool:${agentId ?? ''}`)
      const entries = [
        {
          name: 'a1',
          managed: true,
          available: true,
          tokens: 10,
          tags: ['read'],
          baseCandidate: true,
          state: 'active',
          pluginId: 'pa',
        },
        {
          name: 'b1',
          managed: true,
          available: true,
          tokens: 20,
          tags: ['write'],
          baseCandidate: false,
          state: 'denied',
          pluginId: 'pb',
        },
        {
          name: 'c1',
          managed: false,
          available: false,
          reasonCode: 'SERVICE_DOWN',
          tokens: null,
          tags: ['web'],
          baseCandidate: false,
          state: 'manual',
          pluginId: 'pc',
        },
      ]
      return entries
    },
    auditEvents(limit?: number, kind?: string) {
      calls.push(`audit:${limit}:${kind ?? ''}`)
      return [{ ts: 1, kind: 'unlock', actor: 'user' }]
    },
    getConfig() {
      return { revision: state.revision, config: state.cfg }
    },
    updateConfig(patch: unknown, opts: { ifMatch: number }) {
      calls.push(`updateConfig:${opts.ifMatch}`)
      if (opts.ifMatch !== state.revision)
        return { ok: false, code: 'GW-E-605', revision: state.revision }
      state.revision += 1
      state.cfg = { ...state.cfg, ...(patch as Record<string, unknown>) }
      return { ok: true, revision: state.revision, config: state.cfg }
    },
    ...overrides,
  }
  return { svc, state, calls }
}

async function call(
  bridge: ReturnType<typeof createBridge>,
  method: string,
  url: string,
  opts: {
    body?: unknown
    rawBody?: string
    headers?: Record<string, string>
    remote?: string
    encrypted?: boolean
  } = {},
): Promise<MockRes> {
  const req = new MockReq()
  req.method = method
  req.url = url
  req.headers = {
    host: '127.0.0.1:4321',
    'x-dsh-tg-desktop': '1',
    ...(opts.body !== undefined || opts.rawBody !== undefined
      ? { 'content-type': 'application/json' }
      : {}),
    ...opts.headers,
  }
  req.socket = {
    remoteAddress: opts.remote ?? '127.0.0.1',
    ...(opts.encrypted ? { encrypted: true } : {}),
  }
  const raw = opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined)
  if (raw !== undefined) {
    req.headers['content-length'] = String(Buffer.byteLength(raw))
    setImmediate(() => {
      req.emit('data', Buffer.from(raw))
      req.emit('end')
    })
  } else {
    setImmediate(() => req.emit('end'))
  }
  const res = new MockRes()
  await bridge.handle(req as never, res as never)
  return res
}

function bridgeFor(
  svc: GatewayServiceFace | null,
  cfg: Partial<BridgeConfig> = {},
  now?: () => number,
) {
  const merged = { ...BASE_CFG, ...cfg }
  return createBridge({ getService: () => svc, config: merged, now })
}

describe('bridge helpers & config', () => {
  it('normalizes and clamps bridge config', () => {
    expect(normalizeBridgeConfig(undefined)).toEqual({
      enabled: true,
      maxBodyBytes: 262144,
      timeoutMs: 60000,
      writeRatePerSec: 10,
      writeRateBurst: 20,
      readRatePerSec: 50,
      readRateBurst: 100,
    })
    const cfg = normalizeBridgeConfig({
      enabled: false,
      maxBodyBytes: 10,
      timeoutMs: 999999,
      writeRatePerSec: -5,
      writeRateBurst: '7',
      readRatePerSec: 0,
      readRateBurst: 9999,
    })
    expect(cfg.enabled).toBe(false)
    expect(cfg.maxBodyBytes).toBe(1024)
    expect(cfg.timeoutMs).toBe(120000)
    expect(cfg.writeRatePerSec).toBe(1)
    expect(cfg.writeRateBurst).toBe(7)
    expect(cfg.readRatePerSec).toBe(1)
    expect(cfg.readRateBurst).toBe(2000)
  })

  it('ETag / If-None-Match / If-Match helpers', () => {
    const tag = computeEtag({ a: 1 })
    expect(tag).toMatch(/^"[0-9a-f]{16}"$/)
    expect(computeEtag({ a: 1 })).toBe(tag)
    const req = new MockReq()
    req.headers['if-none-match'] = `W/${tag}`
    expect(ifNoneMatch(req as never, tag)).toBe(true)
    req.headers['if-none-match'] = '*'
    expect(ifNoneMatch(req as never, tag)).toBe(true)
    req.headers['if-none-match'] = '"nope"'
    expect(ifNoneMatch(req as never, tag)).toBe(false)
    req.headers['if-match'] = '"12"'
    expect(parseIfMatch(req as never)).toBe(12)
    req.headers['if-match'] = 'W/"0"'
    expect(parseIfMatch(req as never)).toBe(0)
    req.headers['if-match'] = 'abc'
    expect(parseIfMatch(req as never)).toBeNull()
    delete req.headers['if-match']
    expect(parseIfMatch(req as never)).toBeNull()
  })

  it('exposes 13 registrations (12 exact + 1 workspaces prefix) covering 19 logical routes', () => {
    const bridge = bridgeFor(makeService().svc)
    expect(bridge.routes).toHaveLength(13)
    expect(bridge.routes.filter((r) => r.kind === 'exact')).toHaveLength(12)
    const prefix = bridge.routes.filter((r) => r.kind === 'prefix')
    expect(prefix).toHaveLength(1)
    expect(prefix[0]?.path).toBe(WORKSPACES_BASE)
    expect(
      bridge.routes.every((r) => r.auth === 'anonymous' && typeof r.handler === 'function'),
    ).toBe(true)
    expect(bridgeRoutes(bridge.handle)).toHaveLength(13)
  })

  it('registerBridge uses single-object routes and isolates per-route failures', () => {
    const bridge = bridgeFor(makeService().svc)
    const seen: Array<{ kind: string; path: string }> = []
    const disposed: string[] = []
    const web: WebServerFace = {
      register(route: WebRoute) {
        if (route.path.endsWith('/status')) throw new Error('duplicate')
        seen.push({ kind: route.kind, path: route.path })
        return () => disposed.push(route.path)
      },
    }
    const dispose = registerBridge(web, bridge)
    expect(seen).toHaveLength(12)
    expect(seen.some((r) => r.path === `${API_BASE}/status`)).toBe(false)
    dispose()
    expect(disposed).toHaveLength(12)
    expect(registerBridge({}, bridge)).toBeTypeOf('function')
  })
})

describe('bridge read routes', () => {
  it('GET /status returns data with ETag and supports 304', async () => {
    const { svc } = makeService()
    const bridge = bridgeFor(svc)
    const res = await call(bridge, 'GET', `${API_BASE}/status`)
    expect(res.statusCode).toBe(200)
    expect(res.json().ok).toBe(true)
    expect(res.json().data.gateway.version).toBe('1.19.0')
    expect(res.headers.etag).toBeTruthy()
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-frame-options']).toBe('DENY')
    const cached = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { 'if-none-match': String(res.headers.etag) },
    })
    expect(cached.statusCode).toBe(304)
    expect(cached.text).toBe('')
  })

  it('maps session index to agentId and hides raw ids', async () => {
    const { svc, calls } = makeService()
    const bridge = bridgeFor(svc)
    const res = await call(bridge, 'GET', `${API_BASE}/status?session=s1`)
    expect(res.statusCode).toBe(200)
    expect(res.json().data.session.index).toBe('s1')
    expect(res.text.includes('agent-1')).toBe(false)
    expect(calls).toContain('status:agent-1')
    const unknown = await call(bridge, 'GET', `${API_BASE}/status?session=s9`)
    expect(unknown.statusCode).toBe(404)
    expect(unknown.json()).toMatchObject({ ok: false, code: 'GW-E-504' })
    const bad = await call(bridge, 'GET', `${API_BASE}/status?session=agent-1`)
    expect(bad.statusCode).toBe(404)
    expect(bad.json().code).toBe('GW-E-504')
  })

  it('GET /sessions, /pool filters & limits, /explain, /audit', async () => {
    const { svc, calls } = makeService()
    const bridge = bridgeFor(svc)
    const sessions = await call(bridge, 'GET', `${API_BASE}/sessions`)
    expect(sessions.json().data.sessions).toHaveLength(1)

    const pool = await call(bridge, 'GET', `${API_BASE}/pool?limit=2&session=s1`)
    expect(pool.statusCode).toBe(200)
    expect(pool.json().data.map((e: { name: string }) => e.name)).toEqual(['a1', 'b1'])
    expect(calls).toContain('pool:agent-1')
    const filtered = await call(bridge, 'GET', `${API_BASE}/pool?q=web&state=manual`)
    expect(filtered.json().data.map((e: { name: string }) => e.name)).toEqual(['c1'])
    const byPlugin = await call(bridge, 'GET', `${API_BASE}/pool?q=pb`)
    expect(byPlugin.json().data.map((e: { name: string }) => e.name)).toEqual(['b1'])
    const huge = await call(bridge, 'GET', `${API_BASE}/pool?limit=9999`)
    expect(huge.json().data).toHaveLength(3)

    const noSession = await call(bridge, 'GET', `${API_BASE}/explain?tool=a1`)
    expect(noSession.statusCode).toBe(400)
    expect(noSession.json().code).toBe('GW-E-601')
    const explain = await call(bridge, 'GET', `${API_BASE}/explain?session=s1&tool=a1`)
    expect(explain.statusCode).toBe(200)
    expect(explain.json().data.tool).toBe('a1')
    const badTool = await call(
      bridge,
      'GET',
      `${API_BASE}/explain?session=s1&tool=${encodeURIComponent('a b')}`,
    )
    expect(badTool.statusCode).toBe(400)
    const lost = await call(bridge, 'GET', `${API_BASE}/explain?session=s9&tool=a1`)
    expect(lost.statusCode).toBe(404)

    const audit = await call(bridge, 'GET', `${API_BASE}/audit?limit=9999&kind=unlock`)
    expect(audit.statusCode).toBe(200)
    expect(audit.json().data).toHaveLength(1)
    expect(calls).toContain('audit:500:unlock')
    const auditEmptyKind = await call(bridge, 'GET', `${API_BASE}/audit`)
    expect(auditEmptyKind.statusCode).toBe(200)
    expect(calls).toContain('audit:100:')
  })

  it('returns 404 for unknown routes and 503 when service is missing', async () => {
    const { svc } = makeService()
    const bridge = bridgeFor(svc)
    const unknown = await call(bridge, 'GET', `${API_BASE}/nope`)
    expect(unknown.statusCode).toBe(404)
    expect(unknown.json().code).toBe('GW-E-604')
    const badWs = await call(bridge, 'GET', `${API_BASE}/workspaces/xyz`)
    expect(badWs.statusCode).toBe(404)
    expect(badWs.json().code).toBe('GW-E-612')

    const none = bridgeFor(null)
    const r = await call(none, 'GET', `${API_BASE}/status`)
    expect(r.statusCode).toBe(503)
    expect(r.json().code).toBe('GW-E-604')

    const partial = bridgeFor({ ...svc, getConfig: undefined })
    const missing = await call(partial, 'GET', `${API_BASE}/config`)
    expect(missing.statusCode).toBe(503)
    expect(missing.json().code).toBe('GW-E-604')
  })

  it('GET /pool/plugins returns dynamic plugin metadata, resolves sessions, and fails soft when absent', async () => {
    const unsupported = await call(bridgeFor(makeService().svc), 'GET', `${API_BASE}/pool/plugins`)
    expect(unsupported.statusCode).toBe(503)
    expect(unsupported.json().code).toBe('GW-E-604')

    const { svc, calls } = makeService({
      poolPlugins(agentId?: string) {
        calls.push(`poolPlugins:${agentId ?? ''}`)
        return {
          supported: true,
          sources: ['pluginInventory', 'bundles'],
          capturedAt: 1234,
          hostPluginTotal: 1,
          hostPluginActive: 1,
          hostPluginInstalled: 0,
          unownedCount: 1,
          plugins: [
            {
              pluginId: 'pa',
              title: { zh: '插件甲', en: 'Plugin A' },
              enabled: true,
              phase: 'active',
              origin: 'official',
              installed: false,
              toolCount: 3,
              availableCount: 2,
              managedCount: 2,
            },
          ],
        }
      },
    })
    const bridge = bridgeFor(svc)
    const res = await call(bridge, 'GET', `${API_BASE}/pool/plugins?session=s1`)
    expect(res.statusCode).toBe(200)
    expect(res.json().ok).toBe(true)
    expect(res.json().data.plugins[0].pluginId).toBe('pa')
    expect(res.json().data.hostPluginTotal).toBe(1)
    expect(res.text.includes('agent-1')).toBe(false)
    expect(calls).toContain('poolPlugins:agent-1')

    const badSession = await call(bridge, 'GET', `${API_BASE}/pool/plugins?session=agent-1`)
    expect(badSession.statusCode).toBe(404)
    expect(badSession.json().code).toBe('GW-E-504')
  })
})

describe('bridge security & write guards', () => {
  it('rejects non-loopback, bad Host, cross-site and missing desktop marker', async () => {
    const bridge = bridgeFor(makeService().svc)
    const remote = await call(bridge, 'GET', `${API_BASE}/status`, { remote: '10.0.0.8' })
    expect(remote.statusCode).toBe(403)
    expect(remote.json().code).toBe('GW-E-606')
    const evilHost = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'evil.example:80' },
    })
    expect(evilHost.statusCode).toBe(403)
    const cross = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { tool: 'a1' },
      headers: { origin: 'https://evil.example' },
    })
    expect(cross.statusCode).toBe(403)
    const fetchSite = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    expect(fetchSite.statusCode).toBe(403)
    const noMarker = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { tool: 'a1' },
      headers: { 'x-dsh-tg-desktop': '', origin: '' },
    })
    expect(noMarker.statusCode).toBe(403)
    const ipv6 = await call(bridge, 'GET', `${API_BASE}/status`, {
      remote: '::ffff:127.0.0.1',
      headers: { host: '[::1]:4321' },
    })
    expect(ipv6.statusCode).toBe(200)
    const desktop = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { tool: 'a1' },
      headers: { 'x-dsh-tg-desktop': '1', origin: 'dsh-app://app' },
    })
    expect(desktop.statusCode).toBe(200)
    const sameOrigin = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { tool: 'a1' },
      headers: { origin: 'http://127.0.0.1:4321', 'sec-fetch-site': 'same-origin' },
    })
    expect(sameOrigin.statusCode).toBe(200)
  })

  it('compares Origin/Host host case-insensitively and ignores default ports', async () => {
    const bridge = bridgeFor(makeService().svc)
    const res = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'LOCALHOST:80', origin: 'http://localhost' },
    })
    expect(res.statusCode).toBe(200)
    const mismatch = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'localhost:4321', origin: 'http://evil.example' },
    })
    expect(mismatch.statusCode).toBe(403)
    expect(mismatch.json().code).toBe('GW-E-606')
  })

  it('enforces protocol-aware effective ports, IPv6 hosts and strict tool names (v1.9)', async () => {
    const bridge = bridgeFor(makeService().svc)
    // Host 的显式 80 端口不能与 https 默认 443 误判同源
    const httpsMismatch = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'localhost:80', origin: 'https://localhost' },
    })
    expect(httpsMismatch.statusCode).toBe(403)
    expect(httpsMismatch.json().code).toBe('GW-E-606')
    const httpsMatch = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'localhost:443', origin: 'https://localhost' },
    })
    expect(httpsMatch.statusCode).toBe(200)
    const portMatch = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'localhost:8080', origin: 'http://localhost:8080' },
    })
    expect(portMatch.statusCode).toBe(200)
    const v6Match = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: '[::1]:8080', origin: 'http://[::1]:8080' },
    })
    expect(v6Match.statusCode).toBe(200)
    const v6Mismatch = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: '[::1]:8080', origin: 'http://[::1]:9090' },
    })
    expect(v6Mismatch.statusCode).toBe(403)
    const badPort = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'localhost:99999' },
    })
    expect(badPort.statusCode).toBe(403)
    const upper = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { tool: 'A1' },
    })
    expect(upper.statusCode).toBe(400)
    expect(upper.json().code).toBe('GW-E-601')
  })

  it('enforces method, content-type and body rules', async () => {
    const bridge = bridgeFor(makeService().svc, { maxBodyBytes: 1024 })
    const method = await call(bridge, 'DELETE', `${API_BASE}/status`)
    expect(method.statusCode).toBe(405)
    expect(method.json().code).toBe('GW-E-603')
    expect(method.headers.allow).toBe('GET')
    const opt = await call(bridge, 'OPTIONS', `${API_BASE}/config`)
    expect(opt.statusCode).toBe(405)
    expect(opt.headers.allow).toBe('GET, PUT')

    const badType = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { tool: 'a1' },
      headers: { 'content-type': 'text/plain' },
    })
    expect(badType.statusCode).toBe(415)
    expect(badType.json().code).toBe('GW-E-608')

    const huge = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      rawBody: JSON.stringify({ tool: 'a1', pad: 'x'.repeat(2000) }),
    })
    expect(huge.statusCode).toBe(413)
    expect(huge.json().code).toBe('GW-E-602')

    const invalid = await call(bridge, 'POST', `${API_BASE}/unlock`, { rawBody: '{bad json' })
    expect(invalid.statusCode).toBe(400)
    expect(invalid.json().code).toBe('GW-E-601')

    const empty = await call(bridge, 'POST', `${API_BASE}/unlock`, { rawBody: '' })
    expect(empty.statusCode).toBe(400)
  })

  it('waits for service.ready before dispatching and tolerates readiness failures (v1.10)', async () => {
    const { svc, calls } = makeService({
      async ready() {
        calls.push('ready')
        await new Promise((resolve) => setTimeout(resolve, 5))
      },
    })
    const bridge = bridgeFor(svc)
    const res = await call(bridge, 'GET', `${API_BASE}/status`)
    expect(res.statusCode).toBe(200)
    expect(calls[0]).toBe('ready')
    expect(calls.some((c) => c.startsWith('status'))).toBe(true)
    const failing = makeService({
      async ready() {
        throw new Error('init failed')
      },
    })
    const res2 = await call(bridgeFor(failing.svc), 'GET', `${API_BASE}/status`)
    expect(res2.statusCode).toBe(200)
  })

  it('rejects malformed JSON content-types with a media-type suffix (v1.10)', async () => {
    const bridge = bridgeFor(makeService().svc)
    const res = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { tool: 'a1' },
      headers: { 'content-type': 'application/jsonx' },
    })
    expect(res.statusCode).toBe(415)
    expect(res.json().code).toBe('GW-E-608')
  })

  it('treats encrypted sockets as https default port for portless Host matching (v1.10)', async () => {
    const bridge = bridgeFor(makeService().svc)
    const tls = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'localhost', origin: 'https://localhost' },
      encrypted: true,
    })
    expect(tls.statusCode).toBe(200)
    const plain = await call(bridge, 'GET', `${API_BASE}/status`, {
      headers: { host: 'localhost', origin: 'https://localhost' },
    })
    expect(plain.statusCode).toBe(403)
  })

  it('rate limits writes with token bucket + Retry-After', async () => {
    let now = 1000
    const bridge = bridgeFor(
      makeService().svc,
      { writeRatePerSec: 1, writeRateBurst: 2 },
      () => now,
    )
    const first = await call(bridge, 'POST', `${API_BASE}/unlock`, { body: { tool: 'a1' } })
    const second = await call(bridge, 'POST', `${API_BASE}/unlock`, { body: { tool: 'a1' } })
    const third = await call(bridge, 'POST', `${API_BASE}/unlock`, { body: { tool: 'a1' } })
    expect(first.statusCode).toBe(200)
    expect(second.statusCode).toBe(200)
    expect(third.statusCode).toBe(429)
    expect(third.json().code).toBe('GW-E-607')
    expect(third.headers['retry-after']).toBe('1')
    now += 1000
    const fourth = await call(bridge, 'POST', `${API_BASE}/unlock`, { body: { tool: 'a1' } })
    expect(fourth.statusCode).toBe(200)
  })

  it('rate limits reads with an independent token bucket + Retry-After', async () => {
    let now = 1000
    const bridge = bridgeFor(
      makeService().svc,
      { readRatePerSec: 1, readRateBurst: 2, writeRatePerSec: 1, writeRateBurst: 1 },
      () => now,
    )
    const r1 = await call(bridge, 'GET', `${API_BASE}/status`)
    const r2 = await call(bridge, 'GET', `${API_BASE}/status`)
    const r3 = await call(bridge, 'GET', `${API_BASE}/status`)
    expect(r1.statusCode).toBe(200)
    expect(r2.statusCode).toBe(200)
    expect(r3.statusCode).toBe(429)
    expect(r3.json().code).toBe('GW-E-607')
    expect(r3.headers['retry-after']).toBe('1')
    // 读桶耗尽不影响写桶
    const w1 = await call(bridge, 'POST', `${API_BASE}/unlock`, { body: { tool: 'a1' } })
    expect(w1.statusCode).toBe(200)
    now += 1000
    const r4 = await call(bridge, 'GET', `${API_BASE}/status`)
    expect(r4.statusCode).toBe(200)
  })
})

describe('bridge manual actions', () => {
  it('unlock / deny / undeny validate body and pass session agentId', async () => {
    const { svc, calls } = makeService()
    const bridge = bridgeFor(svc)
    const ok = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { session: 's1', tool: 'c1' },
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json()).toEqual({ ok: true, data: { ok: true, activeSetSize: 2 } })
    expect(calls).toContain('unlock:agent-1:c1')
    expect(ok.headers.etag).toBeUndefined()

    const camel = await call(bridge, 'POST', `${API_BASE}/unlock`, {
      body: { session: 's1', tool: 'analyzeImage' },
    })
    expect(camel.statusCode).toBe(200)
    expect(calls).toContain('unlock:agent-1:analyzeImage')

    const denied = await call(bridge, 'POST', `${API_BASE}/unlock`, { body: { tool: 'blocked' } })
    expect(denied.statusCode).toBe(200)
    expect(denied.json().data).toEqual({ ok: false, code: 'GW-E-307' })

    const deny = await call(bridge, 'POST', `${API_BASE}/deny`, {
      body: { session: 's1', tool: 'b1' },
    })
    expect(deny.json().data.ok).toBe(true)
    const undeny = await call(bridge, 'POST', `${API_BASE}/undeny`, { body: { tool: 'b1' } })
    expect(undeny.json().data.ok).toBe(true)
    expect(calls).toContain('deny:b1')
    expect(calls).toContain('undeny:b1')

    const noTool = await call(bridge, 'POST', `${API_BASE}/deny`, { body: { session: 's1' } })
    expect(noTool.statusCode).toBe(400)
    const arrayBody = await call(bridge, 'POST', `${API_BASE}/deny`, { body: [1, 2] })
    expect(arrayBody.statusCode).toBe(400)
    const badSession = await call(bridge, 'POST', `${API_BASE}/deny`, {
      body: { session: 5, tool: 'b1' },
    })
    expect(badSession.statusCode).toBe(400)
    const unknown = await call(bridge, 'POST', `${API_BASE}/deny`, {
      body: { session: 's404', tool: 'b1' },
    })
    expect(unknown.statusCode).toBe(404)
  })

  it('maps thrown errors to fixed 500 envelope without leaking details', async () => {
    const { svc } = makeService({
      status() {
        throw new Error('secret path C:\\Users\\foo')
      },
    })
    const bridge = bridgeFor(svc)
    const res = await call(bridge, 'GET', `${API_BASE}/status`)
    expect(res.statusCode).toBe(500)
    expect(res.json()).toEqual({
      ok: false,
      code: 'GW-E-604',
      message: 'Tool gateway service is unavailable',
    })
    expect(res.text.includes('secret')).toBe(false)
  })
})

describe('bridge config routes', () => {
  it('GET /config uses revision ETag; PUT requires If-Match and maps 605/601', async () => {
    const { svc, state, calls } = makeService()
    const bridge = bridgeFor(svc)
    const get = await call(bridge, 'GET', `${API_BASE}/config`)
    expect(get.statusCode).toBe(200)
    expect(get.headers.etag).toBe('"3"')
    expect(get.json().data.revision).toBe(3)
    const notModified = await call(bridge, 'GET', `${API_BASE}/config`, {
      headers: { 'if-none-match': '"3"' },
    })
    expect(notModified.statusCode).toBe(304)

    const missing = await call(bridge, 'PUT', `${API_BASE}/config`, {
      body: { maxActiveTools: 70 },
    })
    expect(missing.statusCode).toBe(400)
    expect(missing.json().code).toBe('GW-E-601')
    const conflict = await call(bridge, 'PUT', `${API_BASE}/config`, {
      body: { maxActiveTools: 70 },
      headers: { 'if-match': '2' },
    })
    expect(conflict.statusCode).toBe(409)
    expect(conflict.json().code).toBe('GW-E-605')
    const ok = await call(bridge, 'PUT', `${API_BASE}/config`, {
      body: { maxActiveTools: 70 },
      headers: { 'if-match': '"3"' },
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().data.revision).toBe(4)
    expect(state.revision).toBe(4)
    expect(calls).toContain('updateConfig:3')
    // v1.9：需重启生效的配置变更 warnings 透传到响应
    const warnSvc = {
      ...svc,
      updateConfig: () => ({
        ok: true,
        revision: state.revision,
        config: state.cfg,
        warnings: ['WORKSPACE_STORE_DIR_RESTART_REQUIRED'],
      }),
    }
    const warnRes = await call(bridgeFor(warnSvc), 'PUT', `${API_BASE}/config`, {
      body: { maxActiveTools: 70 },
      headers: { 'if-match': String(state.revision) },
    })
    expect(warnRes.statusCode).toBe(200)
    expect(warnRes.json().data.warnings).toEqual(['WORKSPACE_STORE_DIR_RESTART_REQUIRED'])

    const invalid = await call(bridge, 'PUT', `${API_BASE}/config`, {
      body: { maxActiveTools: 70 },
      headers: { 'if-match': '4' },
    })
    expect(invalid.statusCode).toBe(200)
    const badSvc = makeService({
      updateConfig() {
        return {
          ok: false,
          code: 'GW-E-601',
          errors: ['config.maxActiveTools: out of range', 'config.mode: invalid value'],
        }
      },
    })
    const res2 = await call(bridgeFor(badSvc.svc), 'PUT', `${API_BASE}/config`, {
      body: {},
      headers: { 'if-match': '3' },
    })
    expect(res2.statusCode).toBe(400)
    expect(res2.json().code).toBe('GW-E-601')
    // v1.8：配置校验错误路径随错误信封回传（仅字段路径，无用户输入值）
    expect(res2.json().errors).toEqual([
      'config.maxActiveTools: out of range',
      'config.mode: invalid value',
    ])

    // 热禁用：getConfig 返回 enabled=false 后所有路由立即 503
    let dynamic = normalizeBridgeConfig({ enabled: true })
    const hot = createBridge({
      getService: () => svc,
      config: dynamic,
      getConfig: () => dynamic,
    })
    expect((await call(hot, 'GET', `${API_BASE}/status`)).statusCode).toBe(200)
    dynamic = normalizeBridgeConfig({ enabled: false })
    const disabled = await call(hot, 'GET', `${API_BASE}/status`)
    expect(disabled.statusCode).toBe(503)
    expect(disabled.json().code).toBe('GW-E-604')
  })

  it('reports and applies optional host config persistence without regressing fallback', async () => {
    const { svc, state } = makeService()
    const persisted: Array<Record<string, unknown>> = []
    const okBridge = createBridge({
      getService: () => svc,
      config: BASE_CFG,
      persistence: {
        info: () => ({ supported: true }),
        persist: async (cfg) => {
          persisted.push(cfg)
          return { persisted: true }
        },
      },
    })
    const get = await call(okBridge, 'GET', `${API_BASE}/config`)
    expect(get.json().data.persistence).toEqual({ supported: true })
    const warnSvc = {
      ...svc,
      updateConfig: () => ({
        ok: true,
        revision: state.revision,
        config: state.cfg,
        warnings: ['WORKSPACE_STORE_DIR_RESTART_REQUIRED'],
      }),
    }
    const okRes = await call(
      createBridge({
        getService: () => warnSvc,
        config: BASE_CFG,
        persistence: {
          info: () => ({ supported: true }),
          persist: async (cfg) => {
            persisted.push(cfg)
            return { persisted: true }
          },
        },
      }),
      'PUT',
      `${API_BASE}/config`,
      { body: { maxActiveTools: 70 }, headers: { 'if-match': '3' } },
    )
    expect(okRes.statusCode).toBe(200)
    expect(okRes.json().data.persistence).toEqual({ supported: true, persisted: true })
    expect(okRes.json().data.warnings).toBeUndefined()
    expect(persisted).toContainEqual(state.cfg)

    const failRes = await call(
      createBridge({
        getService: () => warnSvc,
        config: BASE_CFG,
        persistence: {
          info: () => ({ supported: true }),
          persist: async () => ({ persisted: false, reason: 'failed' }),
        },
      }),
      'PUT',
      `${API_BASE}/config`,
      { body: { maxActiveTools: 70 }, headers: { 'if-match': '3' } },
    )
    expect(failRes.statusCode).toBe(200)
    expect(failRes.json().data.persistence).toEqual({
      supported: true,
      persisted: false,
      reason: 'failed',
    })
    expect(failRes.json().data.warnings).toEqual(['WORKSPACE_STORE_DIR_RESTART_REQUIRED'])

    const thrownRes = await call(
      createBridge({
        getService: () => svc,
        config: BASE_CFG,
        persistence: {
          info: () => ({ supported: true }),
          persist: async () => {
            throw new Error('secret-path C:/Users/private')
          },
        },
      }),
      'PUT',
      `${API_BASE}/config`,
      { body: { maxActiveTools: 70 }, headers: { 'if-match': '3' } },
    )
    expect(thrownRes.statusCode).toBe(200)
    expect(thrownRes.json().data.persistence).toEqual({
      supported: true,
      persisted: false,
      reason: 'failed',
    })
    expect(thrownRes.text).not.toContain('secret-path')

    const fresh = makeService()
    const noPersistence = bridgeFor(fresh.svc)
    const fallbackGet = await call(noPersistence, 'GET', `${API_BASE}/config`)
    expect(fallbackGet.json().data.persistence).toEqual({ supported: false })
    const fallbackPut = await call(noPersistence, 'PUT', `${API_BASE}/config`, {
      body: { maxActiveTools: 70 },
      headers: { 'if-match': '3' },
    })
    expect(fallbackPut.statusCode).toBe(200)
    expect(fallbackPut.json().data.persistence).toEqual({
      supported: false,
      persisted: false,
      reason: 'unavailable',
    })
  })
})

describe('bridge workspace routes', () => {
  it('list & detail with revision ETag and 404 for unknown index', async () => {
    const { svc } = makeService()
    const bridge = bridgeFor(svc)
    const list = await call(bridge, 'GET', WORKSPACES_BASE)
    expect(list.statusCode).toBe(200)
    expect(list.json().data.workspaces).toHaveLength(1)
    const detailRes = await call(bridge, 'GET', `${WORKSPACES_BASE}/w1`)
    expect(detailRes.statusCode).toBe(200)
    expect(detailRes.headers.etag).toBe('"2"')
    expect(detailRes.json().data.index).toBe('w1')
    const notMod = await call(bridge, 'GET', `${WORKSPACES_BASE}/w1`, {
      headers: { 'if-none-match': '"2"' },
    })
    expect(notMod.statusCode).toBe(304)
    const missing = await call(bridge, 'GET', `${WORKSPACES_BASE}/w9`)
    expect(missing.statusCode).toBe(404)
    expect(missing.json().code).toBe('GW-E-612')
    const wrongMethod = await call(bridge, 'POST', `${WORKSPACES_BASE}/w1`, { body: {} })
    expect(wrongMethod.statusCode).toBe(405)
    expect(wrongMethod.headers.allow).toBe('GET, PUT, DELETE')
    const listPost = await call(bridge, 'POST', WORKSPACES_BASE, { body: {} })
    expect(listPost.statusCode).toBe(405)
    expect(listPost.headers.allow).toBe('GET')
  })

  it('PUT /workspaces/:idx enforces If-Match and maps conflict/invalid/not-found', async () => {
    const { svc, state, calls } = makeService()
    const bridge = bridgeFor(svc)
    const noIfMatch = await call(bridge, 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: { mode: 'custom' },
    })
    expect(noIfMatch.statusCode).toBe(400)
    expect(noIfMatch.json().code).toBe('GW-E-601')
    const conflict = await call(bridge, 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: { mode: 'custom' },
      headers: { 'if-match': '1' },
    })
    expect(conflict.statusCode).toBe(409)
    expect(conflict.json().code).toBe('GW-E-609')
    const ok = await call(bridge, 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: {
        mode: 'custom',
        pinned: ['a1'],
        denied: [],
        scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
      },
      headers: { 'if-match': '2' },
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().data.revision).toBe(3)
    expect(calls).toContain('putWorkspace:w1:2')
    const unknown = await call(bridge, 'PUT', `${WORKSPACES_BASE}/w9`, {
      body: { mode: 'custom' },
      headers: { 'if-match': '0' },
    })
    expect(unknown.statusCode).toBe(404)
    expect(unknown.json().code).toBe('GW-E-612')
    const arrayBody = await call(bridge, 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: [],
      headers: { 'if-match': '3' },
    })
    expect(arrayBody.statusCode).toBe(400)

    const degraded = makeService({
      async putWorkspace() {
        return { ok: false, code: 'GW-E-611' }
      },
    })
    const degRes = await call(bridgeFor(degraded.svc), 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: {},
      headers: { 'if-match': '2' },
    })
    expect(degRes.statusCode).toBe(503)
    expect(degRes.json().code).toBe('GW-E-611')
    const invalidPolicy = makeService({
      async putWorkspace() {
        return { ok: false, code: 'GW-E-610' }
      },
    })
    const invRes = await call(bridgeFor(invalidPolicy.svc), 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: {},
      headers: { 'if-match': '2' },
    })
    expect(invRes.statusCode).toBe(400)
    expect(invRes.json().code).toBe('GW-E-610')
    expect(state.detail.index).toBe('w1')
  })

  it('DELETE returns summary and POST suggestions validates and forwards', async () => {
    const { svc, calls } = makeService()
    const bridge = bridgeFor(svc)
    const sug = await call(bridge, 'POST', `${WORKSPACES_BASE}/w1/suggestions`, {
      body: { tool: 'c1', action: 'accept' },
      headers: { 'if-match': '2' },
    })
    expect(sug.statusCode).toBe(200)
    expect(sug.json().data.revision).toBe(3)
    expect(calls).toContain('suggest:w1:c1:accept:2')
    const badAction = await call(bridge, 'POST', `${WORKSPACES_BASE}/w1/suggestions`, {
      body: { tool: 'c1', action: 'promote' },
      headers: { 'if-match': '3' },
    })
    expect(badAction.statusCode).toBe(400)
    expect(badAction.json().code).toBe('GW-E-610')
    const badTool = await call(bridge, 'POST', `${WORKSPACES_BASE}/w1/suggestions`, {
      body: { tool: '', action: 'accept' },
      headers: { 'if-match': '3' },
    })
    expect(badTool.statusCode).toBe(400)
    const missing = await call(bridge, 'POST', `${WORKSPACES_BASE}/w1/suggestions`, {
      body: { tool: 'c1', action: 'accept' },
    })
    expect(missing.statusCode).toBe(400)
    const getSug = await call(bridge, 'GET', `${WORKSPACES_BASE}/w1/suggestions`)
    expect(getSug.statusCode).toBe(405)
    expect(getSug.headers.allow).toBe('POST')

    const delNoMatch = await call(bridge, 'DELETE', `${WORKSPACES_BASE}/w1`)
    expect(delNoMatch.statusCode).toBe(400)
    const delConflict = await call(bridge, 'DELETE', `${WORKSPACES_BASE}/w1`, {
      headers: { 'if-match': '1' },
    })
    expect(delConflict.statusCode).toBe(409)
    const delOk = await call(bridge, 'DELETE', `${WORKSPACES_BASE}/w1`, {
      headers: { 'if-match': '3' },
    })
    expect(delOk.statusCode).toBe(200)
    expect(delOk.json().data.index).toBe('w1')
    expect(delOk.json().data.configured).toBe(false)
    expect(delOk.headers.etag).toBeUndefined()
  })

  it('times out slow handlers with 503 GW-E-604', async () => {
    const { svc } = makeService({
      async putWorkspace() {
        await new Promise((resolve) => setTimeout(resolve, 250))
        return { ok: true }
      },
    })
    const bridge = bridgeFor(svc, { timeoutMs: 100 })
    const res = await call(bridge, 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: {},
      headers: { 'if-match': '2' },
    })
    expect(res.statusCode).toBe(503)
    expect(res.json().code).toBe('GW-E-604')
  })

  it('POST /workspaces/:idx/preview validates body and maps errors', async () => {
    const calls: string[] = []
    const { svc } = makeService({
      previewWorkspace(index: string, patch: { mode?: string }) {
        calls.push(`preview:${index}:${patch.mode ?? ''}`)
        if (index === 'w9') return { ok: false, message: 'workspace: not found' }
        if (patch.mode === 'bad') return { ok: false, message: 'patch.mode: invalid value' }
        return {
          ok: true,
          preview: {
            pinnedCount: 2,
            deniedCount: 0,
            eligibleCount: 1,
            seedTokens: 1,
            allTokens: 2,
            savedRatio: 0.5,
            conflicts: [],
          },
        }
      },
    })
    const bridge = bridgeFor(svc)
    const ok = await call(bridge, 'POST', `${WORKSPACES_BASE}/w1/preview`, {
      body: { mode: 'custom' },
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().data.pinnedCount).toBe(2)
    expect(ok.headers.etag).toBeUndefined()
    expect(calls).toContain('preview:w1:custom')
    const bad = await call(bridge, 'POST', `${WORKSPACES_BASE}/w1/preview`, {
      body: { mode: 'bad' },
    })
    expect(bad.statusCode).toBe(400)
    expect(bad.json().code).toBe('GW-E-610')
    expect(bad.json().errors).toEqual(['patch.mode: invalid value'])
    const missing = await call(bridge, 'POST', `${WORKSPACES_BASE}/w9/preview`, { body: {} })
    expect(missing.statusCode).toBe(404)
    expect(missing.json().code).toBe('GW-E-612')
    const notAllowed = await call(bridge, 'GET', `${WORKSPACES_BASE}/w1/preview`)
    expect(notAllowed.statusCode).toBe(405)
    expect(notAllowed.headers.allow).toBe('POST')
    const { svc: withoutPreview } = makeService({ previewWorkspace: undefined })
    const res503 = await call(bridgeFor(withoutPreview), 'POST', `${WORKSPACES_BASE}/w1/preview`, {
      body: {},
    })
    expect(res503.statusCode).toBe(503)
  })
})

describe('bridge mount helper and HMR cleanup', () => {
  it('skips silently without webServer or when bridge is disabled, and registers routes when present', () => {
    const registered: WebRoute[] = []
    const unregistered: WebRoute[] = []
    const { svc } = makeService()
    const noWeb = { get: () => undefined }
    expect(
      mountBridge(noWeb as never, {
        config: normalizeBridgeConfig({ enabled: true }),
        getService: () => svc,
      }),
    ).toBeNull()
    expect(registered).toHaveLength(0)

    const ctx = {
      get(name: string) {
        if (name === 'webServer')
          return {
            register: (route: WebRoute) => {
              registered.push(route)
              return () => unregistered.push(route)
            },
          }
        if (name === 'toolGateway') return svc
        return undefined
      },
    }

    const dispose = mountBridge(ctx as never, {
      config: normalizeBridgeConfig({ enabled: true, maxBodyBytes: 4096 }),
      getService: () => svc,
    })
    expect(registered).toHaveLength(13)
    expect(registered.every((r) => r.kind === 'exact' || r.kind === 'prefix')).toBe(true)
    expect(typeof dispose).toBe('function')
    dispose!()
    expect(unregistered).toHaveLength(13)

    // disabled 时不注册
    const disableCtx = {
      get: () => ({
        register: (route: WebRoute) => {
          registered.push(route)
          return () => undefined
        },
      }),
    }
    expect(
      mountBridge(disableCtx as never, {
        config: normalizeBridgeConfig({ enabled: false }),
        getService: () => svc,
      }),
    ).toBeNull()
    expect(registered).toHaveLength(13)
  })

  it('syncs timeout / rate / body limits from dynamic getConfig without remounting routes', async () => {
    const { svc } = makeService({
      async putWorkspace() {
        await new Promise((resolve) => setTimeout(resolve, 220))
        return { ok: true }
      },
    })
    let dynamic = normalizeBridgeConfig({ timeoutMs: 1000, maxBodyBytes: 4096 })
    const bridge = createBridge({
      getService: () => svc,
      config: normalizeBridgeConfig({ timeoutMs: 5000, maxBodyBytes: 262144 }),
      getConfig: () => dynamic,
    })
    dynamic = normalizeBridgeConfig({ timeoutMs: 100, maxBodyBytes: 1024 })
    const timeoutRes = await call(bridge, 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: {},
      headers: { 'if-match': '2' },
    })
    expect(timeoutRes.statusCode).toBe(503)
    expect(timeoutRes.json().code).toBe('GW-E-604')

    const tooBig = await call(bridge, 'PUT', `${WORKSPACES_BASE}/w1`, {
      body: { blob: 'x'.repeat(2048) },
      headers: { 'if-match': '2' },
    })
    expect(tooBig.statusCode).toBe(413)
    expect(tooBig.json().code).toBe('GW-E-602')
    expect(bridge.config.maxBodyBytes).toBe(1024)
  })
})

describe('v1.12 workspace delete response contract', () => {
  it('returns the deleted summary when no live index entry remains', async () => {
    const { svc, state } = makeService()
    svc.deleteWorkspace = async (_index, opts) => {
      if (opts.ifMatch !== state.detail.revision)
        return { ok: false, code: 'GW-E-609', currentRevision: state.detail.revision }
      state.deleted = true
      return { ok: true, summary: summary(state.detail.revision) }
    }
    const bridge = bridgeFor(svc)
    const res = await call(bridge, 'DELETE', `${WORKSPACES_BASE}/w1`, {
      headers: { 'if-match': '2' },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({
      ok: true,
      data: { index: 'w1', displayName: 'proj-a', configured: true, sessionCount: 1 },
    })
  })
})
