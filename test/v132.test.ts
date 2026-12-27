import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_CONFIG } from '../src/config/defaults.js'
import {
  applyWorkspacePatch,
  cloneScope,
  isProfileTooLarge,
  isTightening,
  validatePatch,
} from '../src/workspace/view.js'
import {
  applyWorkspacePatch as applyPatchDirect,
  cloneScope as cloneScopeDirect,
} from '../src/workspace/patch.js'
import {
  isValidSessionSnapshot,
  sanitizeSessionSnapshot,
  sessionToSnapshot,
} from '../src/storage/state-store.js'
import {
  MAX_AUDIT_EVENTS,
  STATE_SCHEMA_VERSION,
  checksumOf,
  parseStateFile,
} from '../src/storage/state-codec.js'
import {
  emptyHostPluginCatalog,
  readLocalizedPluginText,
  sanitizeHostPluginCatalog,
  sanitizePluginIcon,
} from '../src/host/plugin-catalog.js'
import { API_BASE, WORKSPACES_BASE, bridgeRoutes } from '../src/bridge/routes.js'
import {
  EXACT_GROUPS,
  EXACT_BY_PATH,
  API_BASE as TABLE_API_BASE,
} from '../src/bridge/route-table.js'
import { API_VERSION, CONTRACTS_SCHEMA_VERSION } from '../src/contracts.js'
import { PANEL_CSS, GatewayIcon } from '../src/client/ui.js'
import type { SessionState } from '../src/model/types.js'
import type { WorkspaceProfile } from '../src/contracts.js'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
const lineCount = (rel: string): number => read(rel).split(/\r?\n/).length

describe('v1.32 common-standard file split governance', () => {
  it('keeps split modules below common line ceilings and re-exports compatible APIs', () => {
    expect(lineCount('src/client/ui.ts')).toBeLessThanOrEqual(500)
    expect(lineCount('src/client/panel-css.ts')).toBeLessThanOrEqual(230)
    expect(lineCount('src/client/icons.ts')).toBeLessThanOrEqual(80)
    expect(lineCount('src/workspace/view.ts')).toBeLessThanOrEqual(400)
    expect(lineCount('src/workspace/patch.ts')).toBeLessThanOrEqual(300)
    expect(lineCount('src/storage/state-store.ts')).toBeLessThanOrEqual(450)
    expect(lineCount('src/storage/state-codec.ts')).toBeLessThanOrEqual(420)
    expect(lineCount('src/host/plugin-catalog.ts')).toBeLessThanOrEqual(260)
    expect(lineCount('src/host/plugin-catalog-normalize.ts')).toBeLessThanOrEqual(450)
    expect(lineCount('src/contracts.ts')).toBeLessThanOrEqual(20)
    expect(lineCount('src/bridge/routes.ts')).toBeLessThanOrEqual(400)
    expect(lineCount('src/bridge/route-table.ts')).toBeLessThanOrEqual(540)
    for (const rel of [
      'src/contracts/core.ts',
      'src/contracts/workspace.ts',
      'src/contracts/gateway.ts',
      'src/contracts/pool.ts',
      'src/contracts/audit-config.ts',
      'src/contracts/diagnostics.ts',
    ]) {
      expect(lineCount(rel)).toBeLessThanOrEqual(250)
    }

    const view = read('src/workspace/view.ts')
    expect(view).toContain("from './patch.js'")
    expect(view).not.toContain('export function applyWorkspacePatch')
    const ui = read('src/client/ui.ts')
    expect(ui).toContain("from './panel-css.js'")
    expect(ui).toContain("from './icons.js'")
    expect(ui).not.toContain('export const PANEL_CSS =')
    const store = read('src/storage/state-store.ts')
    expect(store).toContain("from './state-codec.js'")
    expect(store).not.toContain('export function sessionToSnapshot')
    const catalog = read('src/host/plugin-catalog.ts')
    expect(catalog).toContain("from './plugin-catalog-normalize.js'")
    expect(catalog).not.toContain('export function sanitizeHostPluginCatalog')
    const contracts = read('src/contracts.ts')
    expect(contracts).toContain("export * from './contracts/diagnostics.js'")
    const routes = read('src/bridge/routes.ts')
    expect(routes).toContain("from './route-table.js'")
    expect(routes).not.toContain('function buildExactGroups')
  })

  it('keeps version and contract schema strings in sync for 1.32.0', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version: string }
    expect(pkg.version).toBe('1.39.0')
    expect(manifest.version).toBe('1.39.0')
    expect(API_VERSION).toBe('1.39.0')
    expect(CONTRACTS_SCHEMA_VERSION).toBe(1)
    expect(read('src/contracts/diagnostics.ts')).toContain("API_VERSION = '1.39.0'")
    expect(read('src/gateway/core.ts')).toContain("const VERSION = '1.39.0'")
  })
})

describe('v1.32 workspace patch pure domain', () => {
  it('includes patch domain functions via both view re-export and direct patch module', () => {
    expect(applyWorkspacePatch).toBe(applyPatchDirect)
    expect(cloneScope).toBe(cloneScopeDirect)
    const scope = cloneScope({
      restrict: true,
      allowPlugins: ['p1'],
      allowTools: ['read'],
      allowTags: ['fs'],
    })
    expect(scope).toEqual({
      restrict: true,
      allowPlugins: ['p1'],
      allowTools: ['read'],
      allowTags: ['fs'],
    })
  })

  it('validates patch whitelist/bounds without echoing values and applies arrays preserving metadata', () => {
    expect(validatePatch(null, DEFAULT_CONFIG).ok).toBe(false)
    expect(validatePatch({ evil: 1 }, DEFAULT_CONFIG).message).toContain('unknown field')
    expect(validatePatch(JSON.parse('{"__proto__":{}}'), DEFAULT_CONFIG).message).toContain(
      'forbidden',
    )
    expect(validatePatch({ mode: 'bogus' }, DEFAULT_CONFIG).message).toContain('patch.mode')
    const restrictEmpty = validatePatch({ scope: { restrict: true } }, DEFAULT_CONFIG)
    expect(restrictEmpty.ok).toBe(false)
    expect(restrictEmpty.message).toContain('requires at least one allow entry')
    expect(validatePatch({ pinned: ['Bad Tool!'] }, DEFAULT_CONFIG).ok).toBe(false)

    const ok = validatePatch(
      {
        displayName: '  Demo  ',
        mode: 'custom',
        scope: {
          restrict: true,
          allowPlugins: ['p1', 'p1'],
          allowTools: ['read'],
          allowTags: ['fs'],
        },
        pinned: ['read', 'pwsh'],
        denied: ['write'],
        autoPull: { mode: 'auto' },
        clearSuppressed: true,
      },
      DEFAULT_CONFIG,
      10,
    )
    expect(ok.ok).toBe(true)
    expect(ok.patch?.scope?.allowPlugins).toEqual(['p1'])
    expect(ok.patch?.displayName).toBe('Demo')

    const prev: WorkspaceProfile = {
      schemaVersion: 1,
      key: 'k1',
      roots: ['/tmp/w'],
      mode: 'custom',
      scope: cloneScope({
        restrict: true,
        allowPlugins: ['p1'],
        allowTools: ['read'],
        allowTags: [],
      }),
      pinned: [{ tool: 'read', source: 'manual', since: 1 }],
      denied: [{ tool: 'write', source: 'manual', since: 1 }],
      suppressed: [{ tool: 'x', since: 1 }],
      suggestions: [],
      autoPull: { mode: 'off' },
      revision: 2,
      updatedAt: 5,
    }
    const next = applyWorkspacePatch(
      prev,
      {
        pinned: ['read', 'pwsh'],
        denied: ['pwsh'],
        autoPull: { mode: 'suggest' },
        clearSuppressed: true,
      },
      { key: 'k1', roots: ['/tmp/w'], now: 10, defaultAutoPullMode: 'off' },
    )
    expect(next.revision).toBe(3)
    expect(next.updatedAt).toBe(10)
    expect(next.pinned).toEqual([
      { tool: 'read', source: 'manual', since: 1 },
      { tool: 'pwsh', source: 'manual', since: 10 },
    ])
    expect(next.denied).toEqual([{ tool: 'pwsh', source: 'manual', since: 10 }])
    expect(next.suppressed).toEqual([])
    expect(next.autoPull.mode).toBe('suggest')
    expect(isProfileTooLarge(next)).toBe(false)
    expect(isTightening(prev, next)).toBe(true)
    expect(isTightening(prev, prev)).toBe(false)
    expect(isTightening(null, next)).toBe(true)
    expect(isTightening(prev, null)).toBe(true)
  })
})

describe('v1.32 state codec pure domain', () => {
  const fullState = (): SessionState =>
    ({
      agentId: 'agent-1',
      startedAt: 1,
      baseSet: new Set(['read']),
      activeSet: new Set(['read', 'pwsh']),
      suspended: new Set(),
      denied: new Set(),
      feedbackQueue: [],
      promotedTools: [],
      deactivated: undefined,
      manualActivated: undefined,
      feedbackActivated: undefined,
      workspaceKey: 'wk',
      workspaceRevision: 1,
      pinnedSnapshot: [],
      steps: 2,
      lastStepKey: null,
      appliedNames: new Set(['read']),
      appliedFingerprint: 'fp',
      cooldownRemaining: 0,
      cacheHitStreak: 0,
      fingerprintChanges: 0,
      effectiveToolBudget: 10,
      effectiveTokenBudget: 1000,
      adapterMode: null,
    }) as unknown as SessionState

  it('builds snapshot, validates ttl and sanitizes whitelist fields', () => {
    const snap = sessionToSnapshot(fullState(), new Map([['pwsh', 3]]), 100)
    expect(snap.callCounts).toEqual([['pwsh', 3]])
    expect(isValidSessionSnapshot(snap, 200, 300)).toBe(true)
    expect(isValidSessionSnapshot(snap, 500, 300)).toBe(false)
    const clean = sanitizeSessionSnapshot(
      {
        ...snap,
        unknownField: 'drop',
      },
      200,
      300,
    )
    expect(clean).not.toBeNull()
    expect('unknownField' in (clean as Record<string, unknown>)).toBe(false)
    expect(clean?.callCounts).toEqual([['pwsh', 3]])
    expect(sanitizeSessionSnapshot({ ...snap, agentId: '' }, 200, 300)).toBeNull()
  })

  it('round-trips state file checksum and rejects tampered or malformed input', () => {
    const snap = sessionToSnapshot(fullState(), new Map(), 100)
    const data = { sessions: [snap], audit: [], poolCache: null }
    const envelope = {
      schemaVersion: STATE_SCHEMA_VERSION,
      updatedAt: 100,
      checksum: checksumOf(STATE_SCHEMA_VERSION, 100, data),
      data,
    }
    const parsed = parseStateFile(JSON.stringify(envelope), 200, 300)
    expect(parsed?.sessions).toHaveLength(1)
    expect(parseStateFile('not json', 200, 300)).toBeNull()
    expect(parseStateFile(JSON.stringify({ ...envelope, checksum: 'bad' }), 200, 300)).toBeNull()
    expect(parseStateFile(JSON.stringify({ ...envelope, schemaVersion: 99 }), 200, 300)).toBeNull()
    expect(MAX_AUDIT_EVENTS).toBe(20_000)
  })
})

describe('v1.32 host catalog pure normalize domain', () => {
  it('sanitizes plugin text/icon and catalog records via compatibility re-export', () => {
    const localized = readLocalizedPluginText({ zh: '  中文\u0007标题 ', en: 'Hello', ja: 'x' }, 20)
    expect(localized).toEqual({ zh: '中文 标题', en: 'Hello' })
    expect(localized).not.toHaveProperty('ja')
    expect(sanitizePluginIcon('https://evil.example/x.png')).toBeUndefined()
    const okIcon = 'data:image/png;base64,iVBORw0KGgo='
    expect(sanitizePluginIcon(okIcon)).toBe(okIcon)

    const catalog = sanitizeHostPluginCatalog({
      supported: true,
      sources: ['loader', 'evil'],
      capturedAt: 5,
      totalHostPlugins: 1,
      activeHostPlugins: 1,
      installedHostPlugins: 1,
      plugins: [
        {
          pluginId: 'dsh-plugin-demo',
          title: { zh: '演示' },
          enabled: true,
          phase: 'active',
          origin: 'installed',
          installed: true,
        },
      ],
    })
    expect(catalog.supported).toBe(true)
    expect(catalog.sources).toEqual(['loader'])
    expect(catalog.plugins).toHaveLength(1)
    expect(emptyHostPluginCatalog(9).plugins).toEqual([])
    expect(emptyHostPluginCatalog(9).capturedAt).toBe(9)
  })
})

describe('v1.32 bridge route table pure domain', () => {
  it('keeps route constants and exact/prefix route table compatible', () => {
    expect(TABLE_API_BASE).toBe(API_BASE)
    expect(WORKSPACES_BASE).toBe(`${API_BASE}/workspaces`)
    expect(EXACT_GROUPS.length).toBeGreaterThan(10)
    expect(EXACT_BY_PATH.size).toBe(EXACT_GROUPS.length)
    for (const group of EXACT_GROUPS) {
      expect(group.path.startsWith(API_BASE)).toBe(true)
      expect(Object.keys(group.methods).length).toBeGreaterThan(0)
    }
    const routes = bridgeRoutes(async () => undefined)
    expect(routes.filter((r) => r.kind === 'exact').length).toBe(EXACT_GROUPS.length)
    expect(routes.filter((r) => r.kind === 'prefix').map((r) => r.path)).toEqual([
      WORKSPACES_BASE,
      `${API_BASE}/session`,
    ])
  })
})

describe('v1.32 client ui split and contracts barrel', () => {
  it('exposes panel css and icons through ui compatibility re-exports', () => {
    expect(PANEL_CSS).toContain('.tg-root')
    expect(PANEL_CSS.length).toBeGreaterThan(1000)
    expect(typeof GatewayIcon).toBe('function')
  })
})
