import { describe, expect, it } from 'vitest'
import * as entry from '../src/index.js'
import { createClient } from '../src/client/main.js'
import type { WebRoute } from '../src/routes.js'
import type { GatewayServiceFace } from '../src/service.js'

describe('client host entry surface and HMR safety', () => {
  it('exports only the loader four (no default, no test conveniences)', () => {
    expect(Object.keys(entry).sort()).toEqual(['Config', 'apply', 'inject', 'name'])
    expect('default' in entry).toBe(false)
    expect(entry.name).toBe('dsh-tool-gateway-client')
    expect(entry.inject).toEqual(['tools'])
    expect(typeof entry.apply).toBe('function')
  })

  it('unregisters every mounted route when the effect disposes', () => {
    const routes: WebRoute[] = []
    const unregistered: WebRoute[] = []
    const effectDisposers: Array<() => void> = []
    const svc = {
      status: () => ({ sessions: [] }),
      explain: () => null,
    } as unknown as GatewayServiceFace
    const ctx = {
      get(name: string) {
        if (name === 'webServer')
          return {
            register(route: WebRoute) {
              routes.push(route)
              return () => unregistered.push(route)
            },
          }
        if (name === 'toolGateway') return svc
        return undefined
      },
      effect(fn: () => (() => void) | void) {
        const dispose = fn()
        if (typeof dispose === 'function') effectDisposers.push(dispose)
      },
    }

    entry.apply(ctx as never, { enabled: true, maxBodyBytes: 4096 } as never)
    expect(routes).toHaveLength(10)
    expect(effectDisposers).toHaveLength(1)

    effectDisposers[0]!()
    expect(unregistered).toHaveLength(10)
    expect(unregistered.map((r) => r.path).sort()).toEqual(routes.map((r) => r.path).sort())
  })
})

describe('browser client slot contributions', () => {
  it('registers module-stable function components across activations and disposes them', () => {
    const registrations: Array<{
      options: Record<string, unknown>
      render: (props: Record<string, unknown>) => unknown
    }> = []
    const cleanups: Array<() => void> = []
    const ctx = {
      effect(fn: () => (() => void) | void) {
        const dispose = fn()
        if (typeof dispose === 'function') cleanups.push(dispose)
      },
      slots: {
        inject(_slot: string, callback: () => void) {
          callback()
          return () => undefined
        },
        register(
          options: Record<string, unknown>,
          render: (props: Record<string, unknown>) => unknown,
        ) {
          registrations.push({ options, render })
          return () => cleanups.push(() => undefined)
        },
      },
    }

    const client = createClient({} as never)
    const dispose1 = client.apply(ctx)
    const dispose2 = client.apply(ctx)

    // 两次激活注册的组件身份必须保持稳定（模块级 function，不随激活重建）
    expect(registrations).toHaveLength(4)
    expect(registrations[0]!.options.name).toBe('sidebar.panellist')
    expect(registrations[1]!.options.name).toBe('main')
    expect(registrations[0]!.render).toBe(registrations[2]!.render)
    expect(registrations[1]!.render).toBe(registrations[3]!.render)
    expect(registrations[0]!.render.name).toBe('GatewayPanellistIcon')
    expect(registrations[1]!.render.name).toBe('GatewayMainPanel')

    dispose1()
    dispose2()
    expect(cleanups.length).toBeGreaterThanOrEqual(2)
  })
})
