import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sessionRefOf } from '../src/shared/session-ref.js'
import { sha256Hex } from '../src/shared/sha256.js'
import { parseSessionToolsetsFile } from '../src/session/toolset-store.js'
import { cleanupTmpDirs, denialOf, makeAgent, makeCore } from './helpers/core-fixture.js'

const root = join(import.meta.dirname, '..')
const read = (rel: string): string => readFileSync(join(root, rel), 'utf8')

const openCfg = (extra: Record<string, unknown> = {}) => ({
  admissionPolicy: 'open',
  baseTools: ['a1', 'b1'],
  allowEmptyBase: true,
  autoUnlock: true,
  workspace: { autoPull: { mode: 'off' } },
  ...extra,
})

afterEach(() => {
  cleanupTmpDirs()
})

describe('v1.43 session minimal toolset × dynamic unlock closure', () => {
  it('keeps an on-demand unlocked removed tool active across subsequent pre-steps', async () => {
    const core = makeCore(openCfg())
    await core.init()
    const ag = makeAgent('S1', 'C:/W/S1')
    const ref = sessionRefOf('S1') as string
    await core.onPreStep(ag, { messages: [], stepKey: 's1' })
    expect(core.sessionState('S1')?.activeSet.has('b1')).toBe(true)

    const put = await core.putSessionToolset(
      ref,
      { mode: 'custom', removed: ['b1'] },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    expect(core.sessionState('S1')?.activeSet.has('b1')).toBe(false)
    await core.onPreStep(ag, { messages: [], stepKey: 's2' })
    expect(core.sessionState('S1')?.activeSet.has('b1')).toBe(false)
    expect(core.sessionState('S1')?.baseSet.includes('b1')).toBe(false)

    const guard = ag.log.guards[0]!
    const first = denialOf(guard({ name: 'b1', agent: ag }))
    expect(first?.info?.code).toBe('NOT_ACTIVE')
    expect(core.sessionState('S1')?.activeSet.has('b1')).toBe(true)
    expect(core.sessionState('S1')?.feedbackActivated?.has('b1')).toBe(true)
    expect(guard({ name: 'b1', agent: ag })).toBeUndefined()

    await core.onPreStep(ag, { messages: [], stepKey: 's3' })
    const next = core.sessionState('S1')!
    expect(next.activeSet.has('b1')).toBe(true)
    expect(next.feedbackActivated?.has('b1')).toBe(true)
    expect(next.baseSet.includes('b1')).toBe(false)
    expect(denialOf(guard({ name: 'b1', agent: ag }))).toBeUndefined()
    expect(
      core.auditLog.list().filter((e) => e.kind === 'hidden_call_blocked' && e.tool === 'b1'),
    ).toHaveLength(1)
  })

  it('clears stale activation/queue on PUT removal while explicit manual unlock remains sticky', async () => {
    const core = makeCore(openCfg())
    await core.init()
    const ag = makeAgent('S2', 'C:/W/S2')
    const ref = sessionRefOf('S2') as string
    await core.onPreStep(ag, { messages: [], stepKey: 'p1' })
    const state = core.sessionState('S2')!
    state.feedbackQueue.push('b1')
    state.feedbackActivated = new Set(['b1'])
    expect(core.unlock('S2', 'b1')).toMatchObject({ ok: true })
    expect(state.manualActivated?.has('b1')).toBe(true)

    const put = await core.putSessionToolset(
      ref,
      { mode: 'custom', removed: ['b1'] },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    expect(state.activeSet.has('b1')).toBe(false)
    expect(state.feedbackActivated?.has('b1')).toBe(false)
    expect(state.manualActivated?.has('b1')).toBe(false)
    expect(state.feedbackQueue).not.toContain('b1')

    await core.onPreStep(ag, { messages: [], stepKey: 'p2' })
    expect(core.sessionState('S2')?.activeSet.has('b1')).toBe(false)
    expect(core.unlock('S2', 'b1')).toMatchObject({ ok: true })
    expect(core.sessionState('S2')?.manualActivated?.has('b1')).toBe(true)
    await core.onPreStep(ag, { messages: [], stepKey: 'p3' })
    const next = core.sessionState('S2')!
    expect(next.activeSet.has('b1')).toBe(true)
    expect(next.manualActivated?.has('b1')).toBe(true)
    expect(next.baseSet.includes('b1')).toBe(false)
    expect(core.deny('S2', 'b1')).toMatchObject({ ok: true })
    expect(next.manualActivated?.has('b1')).toBe(false)
    expect(next.activeSet.has('b1')).toBe(false)
    expect(next.denied.has('b1')).toBe(true)
  })

  it('does not read host visible tools for already-active calls (hot path)', async () => {
    const core = makeCore(openCfg())
    await core.init()
    const ag = makeAgent('S3', 'C:/W/S3')
    await core.onPreStep(ag, { messages: [], stepKey: 'h1' })
    let reads = 0
    const previous = ag.ctx.tools.getAll
    ag.ctx.tools.getAll = () => {
      reads += 1
      return previous ? previous() : []
    }
    const guard = ag.log.guards[0]!
    expect(guard({ name: 'a1', agent: ag })).toBeUndefined()
    expect(reads).toBe(0)
    expect(denialOf(guard({ name: 'a2', agent: ag }))?.info?.code).toBe('NOT_ACTIVE')
    expect(reads).toBeGreaterThan(0)
  })

  it('rejects persisted entries whose added and removed sets overlap', () => {
    const ref = sessionRefOf('overlap-session') as string
    const entries = [
      {
        ref,
        mode: 'custom' as const,
        added: ['a2'],
        removed: ['a2'],
        revision: 1,
        updatedAt: 1000,
      },
    ]
    const checksum = sha256Hex(JSON.stringify({ version: 1, updatedAt: 1000, entries }))
    const bad = JSON.stringify({ version: 1, updatedAt: 1000, entries, checksum })
    expect(parseSessionToolsetsFile(bad).ok).toBe(false)
    const goodEntries = [{ ...entries[0], added: ['a2'], removed: ['b1'] }]
    const goodChecksum = sha256Hex(
      JSON.stringify({ version: 1, updatedAt: 1000, entries: goodEntries }),
    )
    expect(
      parseSessionToolsetsFile(
        JSON.stringify({
          version: 1,
          updatedAt: 1000,
          entries: goodEntries,
          checksum: goodChecksum,
        }),
      ).ok,
    ).toBe(true)
  })

  it('isolates client editor detail/error/save by current sessionRef across session switches', () => {
    const toolsets = read('src/client/pages/workspaces/session-toolsets.ts')
    expect(toolsets).toContain(
      'const detail = detailRaw && ref && detailRaw.ref === ref ? detailRaw : null',
    )
    expect(toolsets).toContain(
      'const error = errorState && ref && errorState.ref === ref ? errorState.code : null',
    )
    expect(toolsets).toContain('const saveRef = ref')
    expect(toolsets).toContain('const revision = detail.revision')
    expect(toolsets).toContain('if (latestRef.current !== saveRef) return')
    expect(toolsets).toContain('loadingRaw || (!!ref && !detail && !error)')

    const drawer = read('src/client/session-drawer.ts')
    expect(drawer).toContain('if (!open && sessionId) rememberMainSession(sessionId)')
    expect(drawer.match(/rememberMainSession\(/g)).toHaveLength(1)
  })
})
