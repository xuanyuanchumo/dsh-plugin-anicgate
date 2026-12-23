import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as entry from '../src/index.js'
import type { WebRoute } from '../src/bridge/routes.js'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('single-package cordis entry surface', () => {
  it('exports only the loader four (no default, no test conveniences)', () => {
    expect(Object.keys(entry).sort()).toEqual(['Config', 'apply', 'inject', 'name'])
    expect('default' in entry).toBe(false)
    expect(entry.name).toBe('dsh-plugin-anicgate')
    expect(entry.inject).toEqual(['tools'])
    expect(typeof entry.apply).toBe('function')
  })

  it('registers gateway + bridge routes and fully cleans up on effect dispose (HMR safety)', () => {
    const storeDir = mkdtempSync(join(tmpdir(), 'anicgate-entry-'))
    tempDirs.push(storeDir)
    const listeners: Array<{ event: string; listener: (...args: never[]) => unknown }> = []
    const listenerDisposed: string[] = []
    const provided: string[] = []
    const effectDisposers: Array<() => void> = []
    const registeredRoutes: WebRoute[] = []
    const unregisteredRoutes: WebRoute[] = []
    let toolUnregistered = 0
    let serviceDisposed = 0
    let toolRegistered: Record<string, unknown> | null = null
    const registeredToolNames: string[] = []
    const tools = {
      getAll: () => [
        { name: 'a1', description: 'alpha' },
        { name: 'b1', description: 'beta' },
      ],
      register(def: Record<string, unknown>) {
        toolRegistered = def
        registeredToolNames.push(String(def.name))
        return () => {
          toolUnregistered += 1
        }
      },
    }
    const ctx = {
      tools,
      on(event: string, listener: (...args: never[]) => unknown) {
        listeners.push({ event, listener })
        return () => listenerDisposed.push(event)
      },
      get(name: string) {
        if (name === 'webServer')
          return {
            register(route: WebRoute) {
              registeredRoutes.push(route)
              return () => unregisteredRoutes.push(route)
            },
          }
        return undefined
      },
      provide(name: string) {
        provided.push(name)
        return () => {
          serviceDisposed += 1
        }
      },
      effect(fn: () => (() => void) | void) {
        const dispose = fn()
        if (typeof dispose === 'function') effectDisposers.push(dispose)
      },
    }

    entry.apply(
      ctx as never,
      {
        statusToolEnabled: true,
        workspace: { enabled: false, storeDir },
        bridge: { enabled: true, maxBodyBytes: 4096, timeoutMs: 5000 },
      } as never,
    )

    expect(listeners.map((l) => l.event)).toEqual([
      'tools/change',
      'plugin-manager/changed',
      'agent-preset/selected',
      'agent/created',
      'agent/disposed',
      'session/event',
      'agent/pre-step',
    ])
    expect(provided).toEqual(['toolGateway'])
    expect(registeredToolNames).toEqual(['gateway_status', 'gateway_tools'])
    expect(toolRegistered?.name).toBe('gateway_tools')
    expect(registeredRoutes).toHaveLength(14)
    expect(effectDisposers).toHaveLength(1)

    effectDisposers[0]!()
    expect(listenerDisposed.length).toBe(7)
    expect(serviceDisposed).toBe(1)
    expect(toolUnregistered).toBe(2)
    expect(unregisteredRoutes).toHaveLength(14)
    expect(unregisteredRoutes.map((r) => r.path).sort()).toEqual(
      registeredRoutes.map((r) => r.path).sort(),
    )
  })

  it('hot-toggles gateway_status when statusToolEnabled changes (v1.9)', () => {
    const storeDir = mkdtempSync(join(tmpdir(), 'anicgate-entry-'))
    tempDirs.push(storeDir)
    let registerCount = 0
    let unregisterCount = 0
    const effectDisposers: Array<() => void> = []
    let service: {
      updateConfig(patch: unknown, opts: { ifMatch: number }): { ok: boolean; revision?: number }
      status(): { gateway: { configRevision: number } }
    } | null = null
    const tools = {
      getAll: () => [
        { name: 'a1', description: 'alpha' },
        { name: 'b1', description: 'beta' },
      ],
      register() {
        registerCount += 1
        return () => {
          unregisterCount += 1
        }
      },
    }
    const ctx = {
      tools,
      on() {
        return () => undefined
      },
      get() {
        return undefined
      },
      provide(_name: string, svc: unknown) {
        service = svc as typeof service
        return () => undefined
      },
      effect(fn: () => (() => void) | void) {
        const dispose = fn()
        if (typeof dispose === 'function') effectDisposers.push(dispose)
      },
    }
    entry.apply(
      ctx as never,
      {
        statusToolEnabled: false,
        discoveryToolEnabled: false,
        workspace: { enabled: false, storeDir },
        bridge: { enabled: false },
      } as never,
    )
    expect(service).not.toBeNull()
    expect(registerCount).toBe(0)
    const svc = service!
    let res = svc.updateConfig(
      { statusToolEnabled: true },
      { ifMatch: svc.status().gateway.configRevision },
    )
    expect(res.ok).toBe(true)
    expect(registerCount).toBe(1)
    res = svc.updateConfig({ statusToolEnabled: false }, { ifMatch: res.revision! })
    expect(res.ok).toBe(true)
    expect(unregisterCount).toBe(1)
    res = svc.updateConfig({ statusToolEnabled: true }, { ifMatch: res.revision! })
    expect(res.ok).toBe(true)
    expect(registerCount).toBe(2)
    expect(effectDisposers).toHaveLength(1)
    effectDisposers[0]!()
    expect(unregisterCount).toBe(2)
  })

  it('hot-toggles gateway_tools for progressive discovery and validates its schema/execute (v1.20)', async () => {
    const storeDir = mkdtempSync(join(tmpdir(), 'anicgate-entry-'))
    tempDirs.push(storeDir)
    const registered: Array<Record<string, unknown>> = []
    let unregisterCount = 0
    const effectDisposers: Array<() => void> = []
    let service: {
      updateConfig(patch: unknown, opts: { ifMatch: number }): { ok: boolean; revision?: number }
      status(): { gateway: { configRevision: number } }
    } | null = null
    const tools = {
      getAll: () => [{ name: 'a1', description: 'alpha tool' }],
      register(def: Record<string, unknown>) {
        registered.push(def)
        return () => {
          unregisterCount += 1
        }
      },
    }
    const ctx = {
      tools,
      on() {
        return () => undefined
      },
      get() {
        return undefined
      },
      provide(_name: string, svc: unknown) {
        service = svc as typeof service
        return () => undefined
      },
      effect(fn: () => (() => void) | void) {
        const dispose = fn()
        if (typeof dispose === 'function') effectDisposers.push(dispose)
      },
    }
    entry.apply(
      ctx as never,
      {
        statusToolEnabled: false,
        workspace: { enabled: false, storeDir },
        bridge: { enabled: false },
      } as never,
    )
    expect(registered.map((d) => d.name)).toEqual(['gateway_tools'])
    const def = registered[0]!
    expect(def.parameters).toMatchObject({
      type: 'object',
      required: ['action'],
      additionalProperties: false,
    })
    const params = def.parameters as { properties: Record<string, { type?: string }> }
    expect(params.properties.limit?.type).toBe('integer')
    const output = def.output as { render: (a: unknown, v: unknown) => Array<{ text: string }> }
    const rendered = output.render({}, { ok: true, action: 'status', huge: 'x'.repeat(5000) })
    expect(rendered[0]!.text.length).toBeLessThanOrEqual(4000)
    expect(() => JSON.parse(rendered[0]!.text)).not.toThrow()
    const execute = def.execute as (a: unknown, e?: unknown) => Promise<Record<string, unknown>>
    const okStatus = await execute({ action: 'status' }, {})
    expect(okStatus).toMatchObject({ ok: true, action: 'status' })
    const bad = await execute({ action: 'search' }, {})
    expect(bad.ok).toBe(false)
    expect((bad.error as { code: string }).code).toBe('INVALID_ARGS')
    const unknown = await execute({ action: 'status', bogus: 1 }, {})
    expect(unknown.ok).toBe(false)

    const svc = service!
    let res = svc.updateConfig(
      { discoveryToolEnabled: false },
      { ifMatch: svc.status().gateway.configRevision },
    )
    expect(res.ok).toBe(true)
    expect(unregisterCount).toBe(1)
    res = svc.updateConfig(
      { discoveryToolEnabled: true, unmanagedPolicy: 'deny' },
      { ifMatch: res.revision! },
    )
    expect(res.ok).toBe(true)
    expect(registered).toHaveLength(1)
    res = svc.updateConfig({ unmanagedPolicy: 'progressive' }, { ifMatch: res.revision! })
    expect(res.ok).toBe(true)
    expect(registered.map((d) => d.name)).toEqual(['gateway_tools', 'gateway_tools'])
    effectDisposers[0]!()
    expect(unregisterCount).toBe(2)
  })

  it('reads host guidance/deferLoading and passes the session agent to gateway_status', async () => {
    const storeDir = mkdtempSync(join(tmpdir(), 'anicgate-entry-'))
    tempDirs.push(storeDir)
    const listeners: Array<{ event: string; listener: (...args: never[]) => unknown }> = []
    let service: {
      status(agentId?: string): {
        session: { index: string } | null
        gateway: { capabilities: { deferLoading: boolean } }
      }
      pool: {
        current(): { byName: Map<string, { guidance: string | null; deferLoading: boolean }> }
      }
    } | null = null
    let toolRegistered: {
      name?: string
      execute?: (...args: unknown[]) => Promise<unknown>
    } | null = null
    const tools = {
      getAll: () => [
        {
          name: 'g1',
          description: 'guided',
          parameters: {},
          deferLoading: true,
          guidance: { text: 'guide text' },
        },
        {
          name: 'g2',
          description: 'dynamic',
          parameters: {},
          guidance: { text: () => 'dynamic guide' },
        },
        {
          name: 'g3',
          description: 'broken',
          parameters: {},
          guidance: {
            text: () => {
              throw new Error('unreadable')
            },
          },
        },
      ],
      register(def: { name?: string; execute?: (...args: unknown[]) => Promise<unknown> }) {
        toolRegistered = def
        return () => undefined
      },
    }
    const ctx = {
      tools,
      on(event: string, listener: (...args: never[]) => unknown) {
        listeners.push({ event, listener })
        return () => undefined
      },
      get: () => undefined,
      provide(name: string, value: unknown) {
        if (name === 'toolGateway') service = value as typeof service
        return () => undefined
      },
      effect(fn: () => (() => void) | void) {
        fn()
      },
    }
    entry.apply(
      ctx as never,
      {
        statusToolEnabled: true,
        discoveryToolEnabled: false,
        workspace: { enabled: false, storeDir },
        bridge: { enabled: false },
      } as never,
    )
    expect(service).not.toBeNull()
    const pool = service!.pool.current()
    expect(pool.byName.get('g1')?.guidance).toBe('guide text')
    expect(pool.byName.get('g1')?.deferLoading).toBe(true)
    expect(pool.byName.get('g2')?.guidance).toBe('dynamic guide')
    expect(pool.byName.get('g3')?.guidance).toBeNull()
    expect(service!.status().gateway.capabilities.deferLoading).toBe(true)

    // 触发一次 pre-step 建会话，再以带 agent 的 ToolRunContext 调用 gateway_status
    const preStep = listeners.find((l) => l.event === 'agent/pre-step')!.listener as (
      payload: unknown,
      next: () => Promise<{ kind: string }>,
    ) => Promise<unknown>
    const agent = {
      sessionId: 'entry-sess',
      session: { id: 'entry-sess', header: { cwd: undefined } },
      ctx: {
        tools: {
          getAll: () => tools.getAll(),
          restrict: () => () => undefined,
          guard: () => () => undefined,
          on: () => () => undefined,
        },
      },
    }
    await preStep({ agent }, async () => ({ kind: 'allow' }))
    const status = (await toolRegistered!.execute!({}, { agent })) as {
      session: { index: string } | null
    }
    expect(status.session).not.toBeNull()
    const global = (await toolRegistered!.execute!({})) as { session: { index: string } | null }
    expect(global.session).toBeNull()
  })

  it('recollects dynamic catalog when optional plugin services become ready late (v1.19)', async () => {
    const storeDir = mkdtempSync(join(tmpdir(), 'anicgate-entry-'))
    tempDirs.push(storeDir)
    const injectCalls: Array<{ deps: string[]; cb: () => void }> = []
    const effectDisposers: Array<() => void> = []
    let service: {
      poolPlugins(agentId?: string): {
        supported: boolean
        plugins: Array<{
          pluginId: string
          installed: boolean
          origin: string
          version?: string
          title: { zh?: string; en?: string }
        }>
      }
    } | null = null
    let managerAvailable = false
    const inventory = {
      list: async () => ({
        entries: [
          {
            moduleName: 'dsh-late-plugin',
            enabled: true,
            fiberPhase: 'active',
            meta: { title: { zh: '延迟插件' } },
          },
        ],
      }),
    }
    const manager = {
      listBundles: async () => [
        {
          name: 'dsh-late-plugin',
          official: false,
          installed: true,
          enabled: true,
          version: '2.1.0',
        },
      ],
    }
    const ctx = {
      tools: { getAll: () => [{ name: 'late_tool', description: 'late tool' }] },
      on: () => () => undefined,
      get(name: string) {
        if (name === 'pluginInventory') return inventory
        if (name === 'pluginManager') return managerAvailable ? manager : undefined
        return undefined
      },
      inject(deps: string[], cb: () => void) {
        injectCalls.push({ deps, cb })
        return { dispose: () => undefined }
      },
      provide(name: string, value: unknown) {
        if (name === 'toolGateway') service = value as typeof service
        return () => undefined
      },
      effect(fn: () => (() => void) | void) {
        const dispose = fn()
        if (typeof dispose === 'function') effectDisposers.push(dispose)
      },
    }

    entry.apply(
      ctx as never,
      {
        workspace: { enabled: false, storeDir },
        bridge: { enabled: false },
      } as never,
    )
    expect(injectCalls.map((c) => c.deps)).toEqual([
      ['pluginInventory'],
      ['pluginManager'],
      ['agentPresets'],
    ])
    await new Promise((r) => setTimeout(r, 30))
    expect(service).not.toBeNull()
    const early = service!.poolPlugins().plugins
    expect(early).toHaveLength(1)
    expect(early[0]).toMatchObject({
      pluginId: 'dsh-late-plugin',
      installed: false,
      origin: 'runtime',
    })
    expect(early[0].version).toBeUndefined()

    managerAvailable = true
    injectCalls.find((c) => c.deps.includes('pluginManager'))!.cb()
    await new Promise((r) => setTimeout(r, 30))
    const late = service!.poolPlugins().plugins
    expect(late).toHaveLength(1)
    expect(late[0]).toMatchObject({
      pluginId: 'dsh-late-plugin',
      installed: true,
      origin: 'installed',
      version: '2.1.0',
      title: { zh: '延迟插件' },
    })
    for (const dispose of effectDisposers) dispose()
  })

  it('degrades bridge silently when webServer is absent or bridge.enabled=false', () => {
    const storeDir = mkdtempSync(join(tmpdir(), 'anicgate-entry-'))
    tempDirs.push(storeDir)
    const routeCtx = {
      tools: { getAll: () => [] },
      get(name: string) {
        if (name === 'webServer') return { register: () => () => undefined }
        return undefined
      },
      effect(fn: () => (() => void) | void) {
        fn()
      },
    }
    expect(() =>
      entry.apply(
        routeCtx as never,
        {
          workspace: { enabled: false, storeDir },
          bridge: { enabled: false },
        } as never,
      ),
    ).not.toThrow()
    expect(() =>
      entry.apply(
        { tools: { getAll: () => [] }, effect: (fn: () => void) => fn() } as never,
        { workspace: { enabled: false, storeDir } } as never,
      ),
    ).not.toThrow()
  })
})
