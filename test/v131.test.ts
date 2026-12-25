import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  addPassThroughScopeVisible,
  buildDenyKey,
  buildHostUniverseKey,
  computeVisibleSet,
  mergeVisibleNames,
  readHostVisibleNamesFromTools,
} from '../src/gateway/visible-set.js'
import { DEFAULT_SYNONYMS, DEFAULT_CONFIG } from '../src/config/defaults.js'
import { isOpenAdmission, normalizeConfig } from '../src/config.js'
import {
  buildKeywords,
  normalizeKeyword,
  validateAvailability,
  validateManifest,
} from '../src/pool/tool-def.js'
import { MESSAGES, t } from '../src/client/i18n/dict.js'
import { ZH_MESSAGES } from '../src/client/i18n/messages.zh.js'
import { EN_MESSAGES } from '../src/client/i18n/messages.en.js'
import {
  NUM_SPECS,
  asText,
  getPath,
  normalizeNumberDraft,
  setPath,
} from '../src/client/pages/config/model.js'
import type { PoolSnapshot, SessionState, ToolRecord } from '../src/model/types.js'
import type { WorkspaceView } from '../src/workspace/types.js'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
const lineCount = (rel: string): number => read(rel).split(/\r?\n/).length

const toolRec = (over: Partial<ToolRecord>): ToolRecord =>
  ({
    name: 'pwsh',
    registered: true,
    availability: { available: true },
    manifestStatus: 'unmanaged',
    tags: [],
    keywords: [],
    description: '',
    pluginId: null,
    ...over,
  }) as unknown as ToolRecord

const makePool = (records: ToolRecord[], over: Partial<PoolSnapshot> = {}): PoolSnapshot =>
  ({
    names: records.map((r) => r.name),
    all: records,
    byName: new Map(records.map((r) => [r.name, r])),
    internalNames: [],
    overflowNames: [],
    ...over,
  }) as unknown as PoolSnapshot

const makeState = (over: Partial<SessionState> = {}): SessionState =>
  ({
    activeSet: new Set<string>(),
    denied: new Set<string>(),
    suspended: new Set<string>(),
    feedbackQueue: [],
    ...over,
  }) as unknown as SessionState

describe('v1.31 file split governance', () => {
  it('keeps split modules below their line ceilings and removes duplicated implementations', () => {
    expect(lineCount('src/gateway/core.ts')).toBeLessThanOrEqual(3000)
    expect(lineCount('src/config.ts')).toBeLessThanOrEqual(950)
    expect(lineCount('src/pool/pool.ts')).toBeLessThanOrEqual(900)
    expect(lineCount('src/client/i18n/dict.ts')).toBeLessThanOrEqual(120)
    expect(lineCount('src/client/pages/Workspaces.ts')).toBeLessThanOrEqual(1050)
    expect(lineCount('src/client/pages/Config.ts')).toBeLessThanOrEqual(720)
    expect(lineCount('src/host/plugin-owners.ts')).toBeLessThanOrEqual(700)
    for (const rel of [
      'src/gateway/visible-set.ts',
      'src/config/defaults.ts',
      'src/pool/tool-def.ts',
      'src/client/i18n/messages.zh.ts',
      'src/client/i18n/messages.en.ts',
      'src/client/pages/workspaces/matrix-row.ts',
      'src/client/pages/config/model.ts',
      'src/host/owner-evidence.ts',
    ]) {
      expect(lineCount(rel)).toBeLessThanOrEqual(500)
    }

    const core = [
      'core.ts',
      'core-base.ts',
      'core-config-pool.ts',
      'core-preset.ts',
      'core-pre-step.ts',
      'core-agent.ts',
      'core-visible.ts',
      'core-policy.ts',
      'core-service.ts',
    ]
      .map((f) => read(`src/gateway/${f}`))
      .join('\n')
    expect(core).toContain("from './visible-set.js'")
    expect(core).not.toContain('overflowVisible')
    const cfg = read('src/config.ts')
    expect(cfg).toContain("from './config/defaults.js'")
    expect(cfg).not.toContain('export const DEFAULT_SYNONYMS')
    const pool = read('src/pool/pool.ts')
    expect(pool).toContain("from './tool-def.js'")
    expect(pool).not.toContain('export function validateManifest')
    const dict = read('src/client/i18n/dict.ts')
    expect(dict).toContain("from './messages.zh.js'")
    expect(dict).not.toContain("'gateway.github.label'")
    const page = ['Workspaces.ts', 'workspaces/actions.ts', 'workspaces/editor.ts']
      .map((f) => read(`src/client/pages/${f}`))
      .join('\n')
    expect(page).toContain("from './matrix-row.js'")
    expect(page).not.toContain('const renderRow =')
    const cfgPage = read('src/client/pages/Config.ts')
    expect(cfgPage).toContain("from './config/model.js'")
    expect(cfgPage).not.toContain('function normalizeNumberDraft')
    const owners = read('src/host/plugin-owners.ts')
    expect(owners).toContain("from './owner-evidence.js'")
    expect(owners).not.toContain('export function containsIdentifier')
  })

  it('keeps version strings in sync for 1.31.x baseline', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version: string }
    expect(pkg.version).toBe('1.37.0')
    expect(manifest.version).toBe('1.37.0')
    expect(read('src/contracts/diagnostics.ts')).toContain("API_VERSION = '1.37.0'")
    expect(read('src/gateway/core.ts')).toContain("const VERSION = '1.37.0'")
  })
})

describe('v1.31 visible-set pure domain', () => {
  const internal = toolRec({ name: 'gateway_tools' })
  const active = toolRec({ name: 'read' })
  const unmanaged = toolRec({ name: 'custom_tool' })
  const denied = toolRec({ name: 'write' })
  const unregistered = toolRec({ name: 'ghost', registered: false })
  const pool = makePool([internal, active, unmanaged, denied, unregistered], {
    internalNames: ['gateway_tools'],
  })

  it('computes visible set with internal entries, pass-through and denied filters', () => {
    const state = makeState({
      activeSet: new Set(['read', 'write', 'ghost']),
      denied: new Set(['write']),
    })
    const visible = computeVisibleSet(state, null, pool, 'progressive')
    expect(visible.has('gateway_tools')).toBe(true)
    expect(visible.has('read')).toBe(true)
    expect(visible.has('ghost')).toBe(false)
    expect(visible.has('custom_tool')).toBe(false)

    const passThrough = computeVisibleSet(state, null, pool, 'pass-through')
    expect(passThrough.has('custom_tool')).toBe(true)
    // v1.12：溢出工具不得绕过用户禁止
    const overflow = computeVisibleSet(
      state,
      null,
      makePool([...pool.all, toolRec({ name: 'overflowed' })], {
        internalNames: ['gateway_tools'],
        overflowNames: ['overflowed', 'write'],
      }),
      'pass-through',
    )
    expect(overflow.has('overflowed')).toBe(true)
    expect(overflow.has('write')).toBe(false)
  })

  it('honors custom workspace view restrictions and adds scope names for pass-through', () => {
    const view = {
      mode: 'custom',
      allowed: new Set(['read']),
      denied: new Set<string>(),
    } as unknown as WorkspaceView
    const visible = computeVisibleSet(makeState(), view, pool, 'pass-through')
    expect(visible.has('gateway_tools')).toBe(false)
    expect(visible.has('custom_tool')).toBe(false)
    addPassThroughScopeVisible(visible, makeState(), null, pool, ['scope_only_tool'])
    expect(visible.has('scope_only_tool')).toBe(true)
  })

  it('builds universe keys excluding exempt names and deduped deny keys', () => {
    const key1 = buildHostUniverseKey({
      pool,
      sourceNames: ['read', 'src_a'],
      scopeNames: ['src_b'],
      exempt: new Set(['src_b']),
    })
    const key2 = buildHostUniverseKey({
      pool,
      sourceNames: ['read', 'src_a'],
      scopeNames: [],
    })
    expect(key1).toBe(key2)
    expect(key1).not.toContain('src_b')
    expect(key1).toContain('custom_tool')
    const visible = new Set(['read'])
    expect(buildDenyKey(visible, ['read', 'write'])).toBe('write')
    expect(mergeVisibleNames(pool, ['read'], ['x'], ['x', 'y'])).toEqual([
      'gateway_tools',
      'read',
      'custom_tool',
      'write',
      'ghost',
      'x',
      'y',
    ])
  })

  it('reads host visible names fail-soft from tools.getAll()', () => {
    expect(
      readHostVisibleNamesFromTools({
        getAll: () => ['a', { name: 'b' }, { name: 3 }, null],
      }),
    ).toEqual(['a', 'b'])
    expect(readHostVisibleNamesFromTools(null)).toBeNull()
    expect(
      readHostVisibleNamesFromTools({
        getAll: () => {
          throw new Error('boom')
        },
      }),
    ).toBeNull()
  })
})

describe('v1.31 config defaults and validation split', () => {
  it('exposes frozen default synonyms and default config through the compatibility re-export', () => {
    expect(Object.isFrozen(DEFAULT_SYNONYMS)).toBe(true)
    const cfg = normalizeConfig({}).config
    expect(cfg.admissionPolicy).toBe('open')
    expect(cfg).toEqual(DEFAULT_CONFIG)
    expect(isOpenAdmission(DEFAULT_CONFIG)).toBe(true)
    expect(isOpenAdmission({ admissionPolicy: 'legacy-cap' })).toBe(false)
    // 通过 config.ts 兼容 re-export 可读取同一对象
    expect(read('src/config.ts')).toContain('export { DEFAULT_CONFIG, DEFAULT_SYNONYMS }')
  })

  it('validates manifests and availability in the extracted tool-def module', () => {
    const ok = validateManifest({
      schemaVersion: 1,
      plugin: { id: 'official-shell', version: '1.0.0' },
      tool: { name: 'pwsh' },
      tags: ['shell'],
      keywords: ['Shell', 'shell', '!!'],
      hints: { baseCandidate: true, unlockPolicy: 'manual' },
    })
    expect(ok.ok).toBe(true)
    expect(ok.manifest?.keywords).toEqual(['shell'])
    expect(ok.manifest?.hints?.baseCandidate).toBe(false)
    expect(ok.warnings).toContain('MANIFEST_HINT_CONFLICT')
    expect(ok.warnings).toContain('KEYWORD_DROPPED')

    expect(validateManifest(null).code).toBe('GW-E-101')
    expect(validateManifest({ schemaVersion: 1, evil: true }).reason).toBe('unknown:evil')
    expect(validateManifest({ schemaVersion: 2 }).code).toBe('GW-E-103')
    expect(normalizeKeyword('  Shell ')).toBe('shell')
    expect(normalizeKeyword('x')).toBeNull()

    const avail = validateAvailability({
      toolName: 'pwsh',
      available: false,
      revision: 2,
      checkedAt: '2026-12-24T00:00:00Z',
      reasonCode: 'NOPE',
    })
    expect(avail.ok).toBe(true)
    expect(avail.report?.reasonCode).toBe('UNKNOWN')
    expect(validateAvailability({ toolName: 'pwsh', available: true, revision: 0 }).ok).toBe(false)

    const cfg = normalizeConfig({ toolKeywords: { pwsh: ['cmd'] } }).config
    const kw = buildKeywords('pwsh', null, cfg, ['shell'])
    expect(kw).toContain('pwsh')
    expect(kw).toContain('shell')
    expect(kw).toContain('cmd')
  })
})

describe('v1.31 dictionary and config page model split', () => {
  it('splits zh/en message tables with identical key sets', () => {
    expect(Object.keys(ZH_MESSAGES).sort()).toEqual(Object.keys(EN_MESSAGES).sort())
    expect(MESSAGES.zh).toBe(ZH_MESSAGES)
    expect(MESSAGES.en).toBe(EN_MESSAGES)
    expect(t('gateway.github.label')).toBe('dsh-plugin-anicgate')
  })

  it('reads/writes draft paths and normalizes numeric drafts via the extracted model', () => {
    expect(getPath({ a: { b: 1 } }, 'a.b')).toBe(1)
    expect(getPath({ a: null }, 'a.b')).toBeUndefined()
    expect(asText(3)).toBe('3')
    expect(asText({})).toBe('')
    const next = setPath({ a: { b: 1 } }, 'a.c.d', 2)
    expect(next).toEqual({ a: { b: 1, c: { d: 2 } } })

    let draft: Record<string, unknown> = { baseTools: [] }
    for (const spec of NUM_SPECS) draft = setPath(draft, spec.path, spec.min)
    const ok = normalizeNumberDraft(draft)
    expect(ok.ok).toBe(true)

    const stringified = setPath(draft, 'maxActiveTools', '40')
    const parsed = normalizeNumberDraft(stringified)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.value.maxActiveTools).toBe(40)

    const bad = normalizeNumberDraft(setPath(draft, 'maxActiveTools', 'abc'))
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error).toContain('maxActiveTools')

    const tooMany = normalizeNumberDraft({
      ...draft,
      baseTools: Array.from({ length: 999 }, (_, i) => `t${i}`),
    })
    expect(tooMany.ok).toBe(false)
  })
})
