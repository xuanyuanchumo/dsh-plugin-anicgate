import { describe, expect, it } from 'vitest'

import { API_BASE, createBridge } from '../src/bridge/routes.js'
import { normalizeBridgeConfig } from '../src/bridge/config.js'

import { BASE_CFG, makeService, call, bridgeFor } from './helpers/bridge-fixture.js'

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
