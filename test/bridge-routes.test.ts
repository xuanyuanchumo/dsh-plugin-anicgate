import { describe, expect, it } from 'vitest'

import {
  API_BASE,
  SESSION_BASE,
  WORKSPACES_BASE,
  bridgeRoutes,
  registerBridge,
  type WebRoute,
  type WebServerFace,
} from '../src/bridge/routes.js'
import { normalizeBridgeConfig } from '../src/bridge/config.js'

import { computeEtag, ifNoneMatch, parseIfMatch } from '../src/bridge/http.js'

import { MockReq, makeService, call, bridgeFor } from './helpers/bridge-fixture.js'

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

  it('exposes 15 registrations (13 exact + 2 prefixes) covering 21 logical routes', () => {
    const bridge = bridgeFor(makeService().svc)
    expect(bridge.routes).toHaveLength(15)
    expect(bridge.routes.filter((r) => r.kind === 'exact')).toHaveLength(13)
    const prefix = bridge.routes.filter((r) => r.kind === 'prefix')
    expect(prefix).toHaveLength(2)
    expect(prefix.map((r) => r.path)).toEqual([WORKSPACES_BASE, SESSION_BASE])
    expect(
      bridge.routes.every((r) => r.auth === 'anonymous' && typeof r.handler === 'function'),
    ).toBe(true)
    expect(bridgeRoutes(bridge.handle)).toHaveLength(15)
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
    expect(seen).toHaveLength(14)
    expect(seen.some((r) => r.path === `${API_BASE}/status`)).toBe(false)
    dispose()
    expect(disposed).toHaveLength(14)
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
