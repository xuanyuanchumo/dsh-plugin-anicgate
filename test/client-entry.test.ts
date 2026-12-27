import { describe, expect, it } from 'vitest'
import { createClient } from '../src/client/main.js'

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
    expect(registrations).toHaveLength(8)
    expect(registrations[0]!.options.name).toBe('sidebar.panellist')
    expect(registrations[1]!.options.name).toBe('main')
    expect(registrations[2]!.options.name).toBe('conversation.session.header.utilities')
    expect(registrations[3]!.options.name).toBe('conversation.session.panel.section')
    expect(registrations[0]!.render).toBe(registrations[4]!.render)
    expect(registrations[1]!.render).toBe(registrations[5]!.render)
    expect(registrations[2]!.render).toBe(registrations[6]!.render)
    expect(registrations[3]!.render).toBe(registrations[7]!.render)
    expect(registrations[0]!.render.name).toBe('GatewayPanellistIcon')
    expect(registrations[1]!.render.name).toBe('GatewayMainPanel')
    expect(registrations[2]!.options.id).toBe('tool-gateway')
    expect(registrations[3]!.options.id).toBe('tool-gateway')
    expect(registrations[3]!.options.order).toBe(120)

    dispose1()
    dispose2()
    expect(cleanups.length).toBeGreaterThanOrEqual(2)
  })
})
