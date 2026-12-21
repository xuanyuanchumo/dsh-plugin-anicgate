import { describe, expect, it } from 'vitest'
import { createHostConfigPersistence, type ConfigHostFace } from '../src/host/config-editor.js'

interface FakeEntry {
  options?: { id?: string; name?: string }
}

function makeEditor(
  entries: FakeEntry[],
  editImpl?: (entry: FakeEntry, raw: Record<string, unknown>) => unknown,
) {
  const calls: Array<{ entry: FakeEntry; raw: Record<string, unknown> }> = []
  return {
    calls,
    editor: {
      entries: () => entries,
      edit: async (entry: FakeEntry, change: () => Record<string, unknown>) => {
        const raw = change()
        calls.push({ entry, raw })
        if (editImpl) await editImpl(entry, raw)
      },
    },
  }
}

function hostWith(editor: unknown, extra: Partial<ConfigHostFace> = {}): ConfigHostFace {
  return {
    get(name: string) {
      return name === 'configEditor' ? editor : undefined
    },
    ...extra,
  }
}

describe('host configEditor persistence adapter (v1.16)', () => {
  it('reports unsupported when the host has no configEditor or get throws', async () => {
    const p1 = createHostConfigPersistence({})
    expect(p1.info()).toEqual({ supported: false })
    expect(await p1.persist({ enabled: true })).toEqual({
      persisted: false,
      reason: 'unavailable',
    })

    const p2 = createHostConfigPersistence({
      get() {
        throw new Error('service missing')
      },
    })
    expect(p2.info().supported).toBe(false)

    const p3 = createHostConfigPersistence(
      hostWith({ entries: () => [], edit: async () => undefined }),
    )
    expect(p3.info().supported).toBe(false)
  })

  it('prefers the current fiber entry, persists a defensive clone, and returns persisted=true', async () => {
    const own = { options: { id: 'row-own', name: 'dsh-plugin-anicgate' } }
    const other = { options: { id: 'row-other', name: 'dsh-plugin-anicgate' } }
    const { editor, calls } = makeEditor([other, own])
    const host = hostWith(editor, { fiber: { entry: own } })
    const p = createHostConfigPersistence(host)
    expect(p.info()).toEqual({ supported: true })

    const next = { enabled: true, nested: { value: 1 } }
    expect(await p.persist(next)).toEqual({ persisted: true })
    next.nested.value = 99
    expect(calls).toHaveLength(1)
    expect(calls[0]!.entry).toBe(own)
    expect(calls[0]!.raw).toEqual({ enabled: true, nested: { value: 1 } })
  })

  it('falls back to a unique id/name match and refuses ambiguous duplicate rows', async () => {
    const unique = { options: { id: 'custom-row', name: 'dsh-plugin-anicgate' } }
    const p = createHostConfigPersistence(hostWith(makeEditor([unique]).editor))
    expect(p.info().supported).toBe(true)

    const dupA = { options: { id: 'a', name: 'dsh-plugin-anicgate' } }
    const dupB = { options: { id: 'b', name: 'dsh-plugin-anicgate' } }
    const ambiguous = createHostConfigPersistence(hostWith(makeEditor([dupA, dupB]).editor))
    expect(ambiguous.info().supported).toBe(false)
    expect((await ambiguous.persist({})).reason).toBe('unavailable')

    const byId = { options: { id: 'dsh-plugin-anicgate', name: 'something-else' } }
    const pById = createHostConfigPersistence(
      hostWith(makeEditor([byId]).editor, { fiber: { entry: byId } }),
    )
    expect(pById.info().supported).toBe(true)
  })

  it('supports direct configEditor property and handles broken entries()', async () => {
    const entry = { options: { id: 'dsh-plugin-anicgate', name: 'dsh-plugin-anicgate' } }
    const { editor } = makeEditor([entry])
    const p = createHostConfigPersistence({ configEditor: editor })
    expect(p.info().supported).toBe(true)
    expect(await p.persist({ a: 1 })).toEqual({ persisted: true })

    const broken = createHostConfigPersistence({
      configEditor: {
        entries() {
          throw new Error('loader unavailable')
        },
        edit: async () => undefined,
      },
    })
    expect(broken.info().supported).toBe(false)
    expect(await broken.persist({})).toEqual({ persisted: false, reason: 'unavailable' })
  })

  it('isolates editor failures and never leaks raw error text to the caller', async () => {
    const entry = { options: { id: 'dsh-plugin-anicgate', name: 'dsh-plugin-anicgate' } }
    const warnings: string[] = []
    const { editor } = makeEditor([entry], async () => {
      const err = new Error('C:/Users/secret/profile/cordis.patch.yml overridden')
      err.name = 'ConfigOverrideError'
      throw err
    })
    let sawEntry: FakeEntry | null = null
    const host = hostWith(
      {
        entries: () => [entry],
        edit: editor.edit,
      },
      {
        fiber: {
          get entry() {
            sawEntry = entry
            return entry
          },
        },
        logger: { warn: (msg) => warnings.push(msg) },
      },
    )
    const p = createHostConfigPersistence(host)
    const res = await p.persist({ maxActiveTools: 60 })
    expect(res).toEqual({ persisted: false, reason: 'failed' })
    expect(sawEntry).toBe(entry)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('ConfigOverrideError')
    expect(warnings[0]).not.toContain('secret')
  })

  it('serializes concurrent persists and keeps the queue alive after a failure', async () => {
    const entry = { options: { id: 'dsh-plugin-anicgate', name: 'dsh-plugin-anicgate' } }
    let active = 0
    let maxActive = 0
    const order: number[] = []
    const editor = {
      entries: () => [entry],
      async edit(_entry: FakeEntry, change: () => Record<string, unknown>) {
        active += 1
        maxActive = Math.max(maxActive, active)
        const raw = change()
        const n = raw.n as number
        order.push(n)
        await new Promise((done) => setTimeout(done, n === 1 ? 30 : 5))
        active -= 1
        if (n === 1) throw new Error('transient host rejection')
      },
    }
    const p = createHostConfigPersistence(hostWith(editor))
    const [r1, r2, r3] = await Promise.all([
      p.persist({ n: 1 }),
      p.persist({ n: 2 }),
      p.persist({ n: 3 }),
    ])
    expect(maxActive).toBe(1)
    expect(order).toEqual([1, 2, 3])
    expect(r1).toEqual({ persisted: false, reason: 'failed' })
    expect(r2).toEqual({ persisted: true })
    expect(r3).toEqual({ persisted: true })
  })

  it('returns failed when the next config cannot be cloned', async () => {
    const entry = { options: { id: 'dsh-plugin-anicgate', name: 'dsh-plugin-anicgate' } }
    const p = createHostConfigPersistence(hostWith(makeEditor([entry]).editor))
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(await p.persist(cyclic)).toEqual({ persisted: false, reason: 'failed' })
    expect(p.info().supported).toBe(true)
  })
})
