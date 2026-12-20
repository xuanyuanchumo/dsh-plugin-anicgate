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
    const tools = {
      getAll: () => [
        { name: 'a1', description: 'alpha' },
        { name: 'b1', description: 'beta' },
      ],
      register(def: Record<string, unknown>) {
        toolRegistered = def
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
      'agent/created',
      'agent/disposed',
      'agent/pre-step',
    ])
    expect(provided).toEqual(['toolGateway'])
    expect(toolRegistered?.name).toBe('gateway_status')
    expect(registeredRoutes).toHaveLength(10)
    expect(effectDisposers).toHaveLength(1)

    effectDisposers[0]!()
    expect(listenerDisposed.length).toBe(4)
    expect(serviceDisposed).toBe(1)
    expect(toolUnregistered).toBe(1)
    expect(unregisteredRoutes).toHaveLength(10)
    expect(unregisteredRoutes.map((r) => r.path).sort()).toEqual(
      registeredRoutes.map((r) => r.path).sort(),
    )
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
