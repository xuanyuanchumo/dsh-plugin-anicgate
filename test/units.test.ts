import { describe, expect, it, vi } from 'vitest'
import { canonicalize, safeCanonicalize } from '../src/util/canonical.js'
import { sha256Hex } from '../src/cache/sha256.js'
import {
  estimateTokens,
  defDigest,
  estimateToolTokens,
  fingerprint,
} from '../src/cache/fingerprint.js'
import { DEFAULT_CONFIG, normalizeConfig, exportConfig } from '../src/config.js'
import { AuditLog } from '../src/metrics/audit.js'
import { Metrics } from '../src/metrics/metrics.js'
import { HostAdapter, detectCapabilities, type ToolsScopeFace } from '../src/host/adapter.js'
import { apiGet, clearApiCache } from '../src/client/api.js'
import {
  getLocale,
  getLocaleVersion,
  setHostTranslator,
  setLocale,
  subscribeLocaleChange,
} from '../src/client/i18n/dict.js'
import { cmpStr, dedupe, diffSet, sameStringSet, round2 } from '../src/util/text.js'

describe('canonicalize / sha256 / tokens', () => {
  it('normalizes keys deterministically and handles cycles/depth', () => {
    expect(canonicalize({ b: 1, a: [2, { d: 4, c: 3 }] })).toBe('{"a":[2,{"c":3,"d":4}],"b":1}')
    expect(canonicalize({ z: undefined, f: () => 1, n: Number.NaN })).toBe('{"n":null}')
    expect(canonicalize(-0)).toBe('0')
    const cyc: Record<string, unknown> = {}
    cyc.self = cyc
    expect(canonicalize(cyc)).toBe('{"self":"<cycle>"}')
    let deep: unknown = 1
    for (let i = 0; i < 40; i++) deep = { a: deep }
    expect(canonicalize(deep)).toContain('"<depth>"')
    expect(canonicalize({ __proto__: 1, x: 1 } as Record<string, unknown>)).not.toContain(
      '__proto__',
    )
    return expect(safeCanonicalize({ a: 1 }).partial).toBe(false)
  })

  it('sha256 matches known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
    expect(sha256Hex('中文')).toHaveLength(64)
  })

  it('estimates tokens and digests', () => {
    expect(estimateTokens('abc')).toBe(1)
    expect(estimateTokens('你好')).toBe(2)
    expect(
      estimateToolTokens({ name: 'a', description: 'd', parameters: { b: 1, a: 2 } }),
    ).toBeGreaterThan(0)
    const d1 = defDigest({ name: 'a', description: 'd', parameters: {}, keywords: ['x'] })
    const d2 = defDigest({ name: 'a', description: 'd', parameters: {}, keywords: ['x'] })
    expect(d1).toBe(d2)
    expect(d1).toHaveLength(16)
    const pool = {
      byName: new Map([
        ['a', { defDigest: 'd1' }],
        ['b', { defDigest: 'd2' }],
      ]),
    }
    expect(fingerprint(pool, ['a', 'b'])).toBe(fingerprint(pool, ['a', 'b']))
    expect(fingerprint(pool, ['a', 'b'])).not.toBe(fingerprint(pool, ['a']))
  })
})

describe('config validation', () => {
  it('applies defaults and rejects unknown/out-of-range fields', () => {
    const ok = normalizeConfig({
      enabled: true,
      maxActiveTools: 30,
      workspace: { autoPull: { minCalls: 5 } },
    })
    expect(ok.ok).toBe(true)
    expect(ok.config.maxActiveTools).toBe(30)
    expect(ok.config.workspace.autoPull.minCalls).toBe(5)
    expect(ok.config.workspace.autoPull.minSessions).toBe(2)

    const bad = normalizeConfig({ foo: 1 } as Record<string, unknown>)
    expect(bad.ok).toBe(false)
    expect(bad.errors.join(' ')).toContain('config.foo')

    const bad2 = normalizeConfig({
      maxActiveTools: 0,
      mode: 'nope',
      workspace: { maxPinnedTools: 2000 },
    })
    expect(bad2.ok).toBe(false)
    expect(bad2.errors.length).toBeGreaterThanOrEqual(3)

    const bad3 = normalizeConfig({ audit: { x: 1 }, metrics: { y: 1 }, autoPull: 1 })
    expect(bad3.ok).toBe(false)

    const base = normalizeConfig({ maxActiveTools: 33 }).config
    const merged = normalizeConfig({ tokenWarnRatio: 0.9 }, base)
    expect(merged.ok).toBe(true)
    expect(merged.config.maxActiveTools).toBe(33)
    expect(merged.config.tokenWarnRatio).toBe(0.9)
    expect(exportConfig(DEFAULT_CONFIG).enabled).toBe(true)
  })

  it('validates maps and workspace fields', () => {
    const r = normalizeConfig({
      synonyms: { a: ['b'] },
      toolKeywords: { t: ['kk'] },
      workspace: { matchMode: 'bad', applyMode: 'bad' },
    })
    expect(r.ok).toBe(false)
    expect(r.config.synonyms.a).toEqual(['b'])
    expect(r.config.toolKeywords.t).toEqual(['kk'])
    expect(normalizeConfig(JSON.parse('{"toolKeywords":{"__proto__":["x"]}}')).ok).toBe(false)
    expect(normalizeConfig({ synonyms: { a: [1] } }).ok).toBe(false)
    // v1.12：词表超量/非法键/词长与 storeDir 控制字符均严格拒绝（不再静默截断）
    expect(normalizeConfig({ toolKeywords: { t: ['k'] } }).ok).toBe(false)
    expect(normalizeConfig({ toolKeywords: { t: Array(17).fill('kw') } }).ok).toBe(false)
    expect(normalizeConfig({ toolKeywords: { Bad: ['kw'] } }).ok).toBe(false)
    expect(normalizeConfig({ synonyms: { Bad: ['x'] } }).ok).toBe(false)
    expect(normalizeConfig({ synonyms: { a: Array(17).fill('x') } }).ok).toBe(false)
    expect(normalizeConfig({ synonyms: { a: ['x\ny'] } }).ok).toBe(false)
    expect(normalizeConfig({ workspace: { storeDir: 'a\u0000b' } }).ok).toBe(false)
    expect(
      normalizeConfig({
        synonyms: { a: ['x'] },
        maxBaseTools: 0,
        workspace: { autoPull: { mode: 'auto' } },
      }).ok,
    ).toBe(true)
    expect(normalizeConfig({ synonyms: { a: ['x'] }, maxBaseTools: 999 }).ok).toBe(false)
    expect(normalizeConfig({ workspace: { storeDir: 5 } }).ok).toBe(false)
    expect(normalizeConfig({ audit: 5, metrics: 5, statusToolEnabled: 'yes' }).ok).toBe(false)
    expect(normalizeConfig(null).ok).toBe(true)
    expect(normalizeConfig('x').ok).toBe(false)
    expect(normalizeConfig({ synonyms: { a: ['x', 2] } }).ok).toBe(false)
    expect(
      normalizeConfig({ workspace: { autoPull: { idleDemoteDays: 14 } } }).config.workspace.autoPull
        .idleDemoteDays,
    ).toBe(14)
    expect(normalizeConfig({ workspace: { autoPull: { idleDemoteDays: 7 } } }).ok).toBe(false)
  })

  it('validates nested bridge config and preserves it across root config patches', () => {
    const ok = normalizeConfig({
      bridge: {
        enabled: false,
        maxBodyBytes: 4096,
        timeoutMs: 5000,
        writeRatePerSec: 5,
        writeRateBurst: 10,
        readRatePerSec: 20,
        readRateBurst: 40,
      },
    })
    expect(ok.ok).toBe(true)
    expect(ok.config.bridge).toEqual({
      enabled: false,
      maxBodyBytes: 4096,
      timeoutMs: 5000,
      writeRatePerSec: 5,
      writeRateBurst: 10,
      readRatePerSec: 20,
      readRateBurst: 40,
    })
    expect(normalizeConfig({ bridge: 5 }).ok).toBe(false)
    expect(normalizeConfig({ bridge: { nope: true } }).ok).toBe(false)
    expect(normalizeConfig({ bridge: { maxBodyBytes: 10, timeoutMs: 999999 } }).ok).toBe(false)
    const base = normalizeConfig({ bridge: { maxBodyBytes: 8192 } }).config
    const merged = normalizeConfig({ tokenWarnRatio: 0.9 }, base)
    expect(merged.ok).toBe(true)
    expect(merged.config.bridge.maxBodyBytes).toBe(8192)
    expect(merged.config.bridge.timeoutMs).toBe(60000)
  })
})

describe('text utilities / audit / metrics', () => {
  it('text helpers', () => {
    expect(cmpStr('a', 'b')).toBe(-1)
    expect(cmpStr('b', 'a')).toBe(1)
    expect(cmpStr('a', 'a')).toBe(0)
    expect(dedupe([1, 2, 2, 3])).toEqual([1, 2, 3])
    expect(round2(1.234)).toBe(1.23)
    expect(sameStringSet(new Set(['a']), new Set(['a']))).toBe(true)
    expect(sameStringSet(new Set(['a']), new Set(['b']))).toBe(false)
    expect(diffSet(['a', 'b'], ['b', 'c'])).toEqual({ added: ['c'], removed: ['a'] })
  })

  it('audit ring is bounded, expiring and sanitized', () => {
    let now = 1_000_000
    const log = new AuditLog({ now: () => now, maxEntries: () => 3, retentionDays: () => 1 })
    log.push({
      kind: 'a',
      actor: 'system',
      detail: { path: 'C:/secret', ok: 1, s: 'x'.repeat(100) },
    })
    expect(log.list()[0]!.detail).toEqual({ ok: 1, s: 'x'.repeat(80) })
    log.push({ kind: 'b', actor: 'user' })
    log.push({ kind: 'c', actor: 'user' })
    log.push({ kind: 'd', actor: 'user' })
    expect(log.size()).toBe(3)
    expect(log.list(2).map((e) => e.kind)).toEqual(['d', 'c'])
    expect(log.list(10, 'c').map((e) => e.kind)).toEqual(['c'])
    now += 2 * 86_400_000
    log.push({ kind: 'e', actor: 'user' })
    expect(log.size()).toBe(1)
    expect(log.droppedCount()).toBeGreaterThan(0)
    expect(log.push({ kind: 'f', actor: 'user', detail: { path: 'x' } }).detail).toBeUndefined()
  })

  it('metrics counters and histograms', () => {
    const m = new Metrics()
    m.inc('x')
    m.inc('x', { a: '1' }, 2)
    m.observe('t', 5)
    m.observe('t', 10)
    expect(m.counter('x')).toBe(1)
    const snap = m.snapshot()
    expect(snap.x).toBe(1)
    expect(snap['x{a=1}']).toBe(2)
    expect(snap.t_count).toBe(2)
    expect(snap.t_p95_ms).toBe(10)
  })
})

describe('detectCapabilities (host probe)', () => {
  it('degrades to all-false when no host services exist', () => {
    expect(detectCapabilities({})).toEqual({
      restrict: false,
      guard: false,
      preExecute: false,
      toolsChange: false,
      preStep: false,
      getAll: false,
      schemas: false,
      rootRead: false,
      deferLoading: false,
      tokenCounter: false,
      webServer: false,
      workingDirectory: false,
      agentPresets: false,
      workspaceRegistry: false,
    })
  })

  it('detects modern host services via ctx.get and event subscription', () => {
    const tools = {
      restrict: () => undefined,
      guard: () => undefined,
      on: () => () => undefined,
      getAll: () => [],
    }
    const services: Record<string, unknown> = {
      tools,
      webServer: { register: () => () => undefined },
      workingDirectory: {},
      roots: { get: () => [] },
    }
    const caps = detectCapabilities({
      on: () => () => undefined,
      get: (name: string) => services[name],
    })
    expect(caps.restrict).toBe(true)
    expect(caps.guard).toBe(true)
    expect(caps.preExecute).toBe(true)
    expect(caps.toolsChange).toBe(true)
    expect(caps.preStep).toBe(true)
    expect(caps.getAll).toBe(true)
    expect(caps.schemas).toBe(false)
    expect(caps.rootRead).toBe(true)
    expect(caps.webServer).toBe(true)
    expect(caps.workingDirectory).toBe(true)
    // 0.2 时代没有 getAll/on：只靠已有能力降级，不抛错
    const legacy = detectCapabilities({ tools: { restrict: () => undefined, schemas: () => [] } })
    expect(legacy.restrict).toBe(true)
    expect(legacy.schemas).toBe(true)
    expect(legacy.getAll).toBe(false)
    expect(legacy.guard).toBe(false)
  })

  it('recognizes Cordis ctx.on as the 0.3 pre-execute channel and subscribes through it', async () => {
    const listeners = new Map<string, (...args: unknown[]) => unknown>()
    const guards: Array<
      (execution: {
        name?: string
        agent?: unknown
      }) =>
        | string
        | { reason: string; info?: { name: string; code: string; reason?: string } }
        | undefined
    > = []
    const tools: ToolsScopeFace = {
      getAll: () => [],
      guard: (g) => {
        guards.push(g)
        return () => undefined
      },
    }
    const caps = detectCapabilities({
      tools,
      on: (event: string, listener: (...args: unknown[]) => unknown) => {
        listeners.set(event, listener)
        return () => listeners.delete(event)
      },
    })
    expect(caps.preExecute).toBe(true)
    let hiddenCalls = 0
    let visibleCalls = 0
    const adapter = new HostAdapter()
    const disposers = adapter.installHooks(
      tools,
      {
        onHiddenCall: (name) => {
          hiddenCalls += 1
          return name === 'secret' ? { allow: false, code: 'TOOL_NOT_VISIBLE' } : { allow: true }
        },
        onVisibleCall: () => {
          visibleCalls += 1
        },
      },
      {
        guardEnabled: true,
        hostOn: (event, listener) => {
          listeners.set(event, listener as (...args: unknown[]) => unknown)
          return () => listeners.delete(event)
        },
      },
    )
    expect(listeners.has('tools/pre-execute')).toBe(true)
    const pre = listeners.get('tools/pre-execute')!
    const denied = (await pre({ name: 'secret' }, async () => ({ kind: 'allow' }))) as {
      kind: string
      info?: { name?: string; code?: string }
    }
    expect(denied.kind).toBe('deny')
    expect(denied.info).toEqual({ name: 'GatewayHiddenToolError', code: 'TOOL_NOT_VISIBLE' })
    // dsh-tools 0.3+ 的 guard 同样返回 { reason, info }，结构化身份与 pre-execute 一致
    expect(guards).toHaveLength(1)
    expect(guards[0]!({ name: 'secret' })).toEqual({
      reason: 'Tool is not visible in the current gateway scope.',
      info: { name: 'GatewayHiddenToolError', code: 'TOOL_NOT_VISIBLE' },
    })
    expect(guards[0]!({ name: 'open' })).toBeUndefined()
    const allowed = await pre({ name: 'open' }, async () => ({ kind: 'allow' }))
    expect(allowed).toEqual({ kind: 'allow' })
    // 2 次 pre-execute 查询 + 2 次 guard 查询（secret/open）
    expect(hiddenCalls).toBe(4)
    expect(visibleCalls).toBe(1)
    for (const dispose of disposers) dispose()
    expect(listeners.size).toBe(0)
  })
})

describe('client locale reactivity', () => {
  it('notifies subscribers and bumps version on locale or host translator changes', () => {
    setHostTranslator(null)
    setLocale('zh')
    let calls = 0
    const off = subscribeLocaleChange(() => {
      calls += 1
    })
    const version = getLocaleVersion()
    try {
      setLocale('zh')
      expect(calls).toBe(0)
      setLocale('en')
      expect(getLocale()).toBe('en')
      expect(calls).toBe(1)
      expect(getLocaleVersion()).toBe(version + 1)
      setHostTranslator((key) => key)
      expect(calls).toBe(2)
      const same = (key: string): string => key
      setHostTranslator(same)
      setHostTranslator(same)
      expect(calls).toBe(3)
    } finally {
      off()
      setHostTranslator(null)
      setLocale('zh')
    }
    expect(getLocale()).toBe('zh')
  })
})

describe('client api ETag cache', () => {
  it('re-fetches without If-None-Match when the cache is cleared while a 304 is in flight (v1.11)', async () => {
    clearApiCache()
    const seen: Array<Record<string, string>> = []
    let release: (() => void) | null = null
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      seen.push({ ...(init?.headers as Record<string, string>) })
      if (seen.length === 1) {
        return new Response(JSON.stringify({ ok: true, data: { v: 1 } }), {
          status: 200,
          headers: { etag: '"e1"', 'content-type': 'application/json' },
        })
      }
      if (seen.length === 2) {
        await gate
        return new Response(null, { status: 304 })
      }
      return new Response(JSON.stringify({ ok: true, data: { v: 2 } }), {
        status: 200,
        headers: { etag: '"e2"', 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      expect(await apiGet<{ v: number }>('/api/test')).toEqual({ v: 1 })
      const pending = apiGet<{ v: number }>('/api/test')
      await new Promise((resolve) => setTimeout(resolve, 0))
      clearApiCache()
      release!()
      expect(await pending).toEqual({ v: 2 })
      expect(seen).toHaveLength(3)
      expect(seen[1]?.['if-none-match']).toBe('"e1"')
      expect(seen[2]?.['if-none-match']).toBeUndefined()
    } finally {
      vi.unstubAllGlobals()
      clearApiCache()
    }
  })
})
