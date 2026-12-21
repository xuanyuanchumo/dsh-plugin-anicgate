import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { normalizeConfig } from '../src/config.js'
import { PoolRegistry } from '../src/pool/pool.js'
import { scoreCandidates } from '../src/policy/keywords.js'
import { canonicalizeWorkspacePath } from '../src/workspace/path.js'
import { composeWorkspaceView, mergeDeferredWorkspaceView } from '../src/workspace/view.js'
import type { WorkspaceProfile } from '../src/contracts.js'

const SEGMENTS = ['a', 'B', '..', '.', 'x y', '工具'] as const
const ROOTS = ['C:\\', 'D:/', '/', '//Host/Share/'] as const

describe('v1.13 fast-check invariants', () => {
  it('canonicalizeWorkspacePath is idempotent and root-anchored', () => {
    const rawPath = fc
      .tuple(
        fc.constantFrom(...ROOTS),
        fc.array(fc.constantFrom(...SEGMENTS), { maxLength: 7 }),
        fc.boolean(),
      )
      .map(([root, segs, backslash]) => {
        const sep = root === 'C:\\' && backslash ? '\\' : '/'
        // `//` 单独不是合法 UNC（缺 host/share），规范化器按契约返回 null；其余尾部斜杠可归一
        const trailing = backslash && !(root === '/' && segs.length === 0) ? sep : ''
        return root + segs.join(sep) + trailing
      })
    fc.assert(
      fc.property(rawPath, (raw) => {
        const a = canonicalizeWorkspacePath(raw)
        expect(a).not.toBeNull()
        const b = canonicalizeWorkspacePath(a!.canonical)
        expect(b?.canonical).toBe(a!.canonical)
        expect(b?.pathTail).toBe(a!.pathTail)
        expect(/(^|\/)\.\.(\/|$)/.test(a!.canonical)).toBe(false)
        if (/^[A-Za-z]:/.test(raw)) expect(a!.canonical).toMatch(/^[a-z]:\//)
        else if (raw.startsWith('//')) expect(a!.canonical.startsWith('//host/share')).toBe(true)
        else expect(a!.canonical.startsWith('/')).toBe(true)
      }),
      { numRuns: 120 },
    )
  })

  it('keyword scoring is deterministic and bounded with sorted candidates', () => {
    const cfg = normalizeConfig({
      baseTools: [],
      workspace: { autoPull: { mode: 'off' } },
    }).config
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild([
      { name: 'alpha_read', description: 'read alpha', parameters: {} },
      { name: 'beta_write', description: 'write beta', parameters: {} },
      { name: 'gamma.run', description: 'run gamma', parameters: {} },
    ])
    for (const [name, plugin, tag] of [
      ['alpha_read', 'pa', 'read'],
      ['beta_write', 'pb', 'write'],
      ['gamma.run', 'pc', 'run'],
    ] as const) {
      pool.declare({
        schemaVersion: 1,
        plugin: { id: plugin, version: '1' },
        tool: { name },
        tags: [tag],
        keywords: ['alpha', 'beta'],
      })
    }
    const snap = pool.current()
    const opts = {
      allowed: null,
      denied: new Set<string>(),
      active: new Set<string>(),
      suspended: new Set<string>(),
      workspaceCustom: false,
    }
    const textsArb = fc.array(fc.string({ maxLength: 16 }), { maxLength: 6 })
    fc.assert(
      fc.property(textsArb, (texts) => {
        const r1 = scoreCandidates(snap, cfg, texts, opts)
        const r2 = scoreCandidates(snap, cfg, texts, opts)
        expect(r1).toEqual(r2)
        for (const c of r1.candidates) {
          expect(c.score).toBeGreaterThanOrEqual(0)
          expect(c.score).toBeLessThanOrEqual(1)
        }
        const eligible = r1.candidates.filter((c) => c.eligible)
        for (let i = 1; i < eligible.length; i += 1) {
          const prev = eligible[i - 1]!
          const cur = eligible[i]!
          expect(prev.score > cur.score || (prev.score === cur.score && prev.name < cur.name)).toBe(
            true,
          )
        }
      }),
      { numRuns: 80 },
    )
  })

  it('deferred workspace merge preserves tightening and never expands allowed/denied invariants', () => {
    const cfg = normalizeConfig({
      baseTools: ['a1'],
      workspace: { autoPull: { mode: 'off' } },
    }).config
    const names = ['a1', 'b1', 'c1', 'd1', 'e1'] as const
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild(names.map((name) => ({ name, description: name, parameters: {} })))
    for (const name of names) {
      pool.declare({
        schemaVersion: 1,
        plugin: { id: 'p', version: '1' },
        tool: { name },
        tags: ['read'],
      })
    }
    const snap = pool.current()
    const subset = fc.uniqueArray(fc.constantFrom(...names), { maxLength: 4 })
    const mkProfile = (
      pins: string[],
      denied: string[],
      revision: number,
      restrict: boolean,
    ): WorkspaceProfile => ({
      schemaVersion: 1,
      key: 'L:c:/proj',
      roots: ['c:/proj'],
      mode: 'custom',
      scope: { restrict, allowPlugins: [], allowTools: [], allowTags: [] },
      pinned: pins.map((tool) => ({ tool, source: 'manual' as const, since: 1 })),
      denied: denied.map((tool) => ({ tool, source: 'manual' as const, since: 1 })),
      suppressed: [],
      suggestions: [],
      autoPull: { mode: 'off' },
      revision,
      updatedAt: 1,
    })
    fc.assert(
      fc.property(
        subset,
        subset,
        subset,
        subset,
        fc.boolean(),
        fc.boolean(),
        (oldPins, oldDenied, newPins, newDenied, oldRestrict, newRestrict) => {
          const frozen = composeWorkspaceView(
            'w1',
            mkProfile(oldPins, oldDenied, 1, oldRestrict),
            1,
            snap,
            cfg,
          )
          const current = composeWorkspaceView(
            'w1',
            mkProfile(newPins, newDenied, 2, newRestrict),
            2,
            snap,
            cfg,
          )
          const eff = mergeDeferredWorkspaceView(
            frozen,
            current,
            new Set(snap.availableNames),
            snap,
            cfg,
          )
          for (const n of current.denied) expect(eff.denied.has(n)).toBe(true)
          for (const n of eff.allowed) {
            expect(current.allowed.has(n)).toBe(true)
            expect(eff.denied.has(n)).toBe(false)
          }
          for (const n of eff.pinnedEff) expect(frozen.pinnedEff).toContain(n)
          for (const n of eff.seed) expect(eff.allowed.has(n)).toBe(true)
          const eff2 = mergeDeferredWorkspaceView(
            frozen,
            current,
            new Set(snap.availableNames),
            snap,
            cfg,
          )
          expect(eff2).toEqual(eff)
        },
      ),
      { numRuns: 60 },
    )
  })
})
