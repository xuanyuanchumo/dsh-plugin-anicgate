import { describe, expect, it } from 'vitest'

import { WORKSPACES_BASE, createBridge, type WebRoute } from '../src/bridge/routes.js'
import { normalizeBridgeConfig } from '../src/bridge/config.js'
import { mountBridge } from '../src/bridge/mount.js'

import { summary, makeService, call, bridgeFor } from './helpers/bridge-fixture.js'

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
    expect(registered).toHaveLength(14)
    expect(registered.every((r) => r.kind === 'exact' || r.kind === 'prefix')).toBe(true)
    expect(typeof dispose).toBe('function')
    dispose!()
    expect(unregistered).toHaveLength(14)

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
    expect(registered).toHaveLength(14)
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
