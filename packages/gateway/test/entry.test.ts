import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as entry from '../src/index.js'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('gateway cordis entry surface', () => {
  it('exports only the loader four (no default, no test conveniences)', () => {
    expect(Object.keys(entry).sort()).toEqual(['Config', 'apply', 'inject', 'name'])
    expect('default' in entry).toBe(false)
    expect(entry.name).toBe('dsh-tool-gateway')
    expect(entry.inject).toEqual(['tools'])
    expect(typeof entry.apply).toBe('function')
  })

  it('registers listeners/service and fully cleans up on effect dispose (HMR safety)', () => {
    const storeDir = mkdtempSync(join(tmpdir(), 'tg-entry-'))
    tempDirs.push(storeDir)
    const listeners: Array<{ event: string; listener: (...args: never[]) => unknown }> = []
    const listenerDisposed: string[] = []
    const provided: string[] = []
    const effectDisposers: Array<() => void> = []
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
    expect(effectDisposers).toHaveLength(1)

    effectDisposers[0]!()
    expect(listenerDisposed.length).toBe(4)
    expect(serviceDisposed).toBe(1)
    expect(toolUnregistered).toBe(1)
  })
})
