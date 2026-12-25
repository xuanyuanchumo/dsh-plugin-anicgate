import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { API_VERSION, CONTRACTS_SCHEMA_VERSION } from '../src/contracts.js'
import { API_BASE, WORKSPACES_BASE, bridgeRoutes } from '../src/bridge/routes.js'
import {
  API_BASE as TABLE_API_BASE,
  WORKSPACES_BASE as TABLE_WORKSPACES_BASE,
  BridgeError,
} from '../src/bridge/route-table.js'
import { parseLimit, parseToolName } from '../src/bridge/route-parsers.js'
import { classifyWorkspaces } from '../src/bridge/route-workspaces.js'
import { deriveDescriptionKeywords, deriveUnmanagedTags } from '../src/pool/derive.js'
import { RISKY_TERMS, STOPWORDS } from '../src/pool/derive-data.js'
import { DEFAULT_CONFIG } from '../src/config.js'
import { isRecord, pickWorkspace } from '../src/config/validate.js'
import { dayKey, nextSuppress, sanitizeRow } from '../src/workspace/usage.js'
import {
  dayKey as dayKeyDirect,
  nextSuppress as nextSuppressDirect,
  sanitizeRow as sanitizeRowDirect,
} from '../src/workspace/usage-model.js'
import { normalizePluginId, stripComments } from '../src/host/plugin-owners.js'
import {
  normalizePluginId as normalizePluginIdDirect,
  stripComments as stripCommentsDirect,
} from '../src/host/owner-collect.js'
import type { Config } from '../src/config.js'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
const lineCount = (rel: string): number => read(rel).split(/\r?\n/).length

describe('v1.33 third-round common-standard file split governance', () => {
  it('keeps split modules below common line ceilings and preserves re-exports', () => {
    expect(lineCount('src/bridge/route-table.ts')).toBeLessThanOrEqual(260)
    expect(lineCount('src/bridge/route-types.ts')).toBeLessThanOrEqual(90)
    expect(lineCount('src/bridge/route-parsers.ts')).toBeLessThanOrEqual(140)
    expect(lineCount('src/bridge/route-workspaces.ts')).toBeLessThanOrEqual(160)
    expect(lineCount('src/pool/derive.ts')).toBeLessThanOrEqual(360)
    expect(lineCount('src/pool/derive-data.ts')).toBeLessThanOrEqual(200)
    expect(lineCount('src/config.ts')).toBeLessThanOrEqual(450)
    expect(lineCount('src/config/types.ts')).toBeLessThanOrEqual(110)
    expect(lineCount('src/config/validate.ts')).toBeLessThanOrEqual(410)
    expect(lineCount('src/workspace/usage.ts')).toBeLessThanOrEqual(420)
    expect(lineCount('src/workspace/usage-model.ts')).toBeLessThanOrEqual(150)
    expect(lineCount('src/host/plugin-owners.ts')).toBeLessThanOrEqual(460)
    expect(lineCount('src/host/owner-collect.ts')).toBeLessThanOrEqual(220)
    expect(lineCount('src/host/owner-types.ts')).toBeLessThanOrEqual(80)

    const routeTable = read('src/bridge/route-table.ts')
    expect(routeTable).toContain("export * from './route-types.js'")
    expect(routeTable).toContain("from './route-workspaces.js'")
    expect(routeTable).not.toContain('export function parseToolName')
    expect(routeTable).not.toContain('export async function handleWorkspaces')
    const derive = read('src/pool/derive.ts')
    expect(derive).toContain("from './derive-data.js'")
    expect(derive).not.toContain('const STOPWORDS = new Set')
    const config = read('src/config.ts')
    expect(config).toContain("from './config/validate.js'")
    expect(config).toContain("from './config/types.js'")
    expect(config).not.toContain('function pickWorkspace')
    const usage = read('src/workspace/usage.ts')
    expect(usage).toContain("export * from './usage-model.js'")
    expect(usage).not.toContain('export function eligibilityForAutoPull')
    const owners = read('src/host/plugin-owners.ts')
    expect(owners).toContain("from './owner-collect.js'")
    expect(owners).toContain("from './owner-types.js'")
    expect(owners).not.toContain('export function stripComments')
  })

  it('keeps version and contract schema strings in sync for 1.36.0', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version: string }
    expect(pkg.version).toBe('1.36.0')
    expect(manifest.version).toBe('1.36.0')
    expect(API_VERSION).toBe('1.36.0')
    expect(CONTRACTS_SCHEMA_VERSION).toBe(1)
    expect(read('src/contracts/diagnostics.ts')).toContain("API_VERSION = '1.36.0'")
    expect(read('src/gateway/core.ts')).toContain("const VERSION = '1.36.0'")
  })
})

describe('v1.33 bridge route split pure domains', () => {
  it('keeps route constants identical and exposes parser/classifier behavior', () => {
    expect(TABLE_API_BASE).toBe(API_BASE)
    expect(TABLE_WORKSPACES_BASE).toBe(WORKSPACES_BASE)
    expect(bridgeRoutes().length).toBeGreaterThan(0)
    expect(parseToolName('  read_file ')).toBe('read_file')
    expect(() => parseToolName('bad name!')).toThrow(BridgeError)
    expect(parseLimit(new URL('http://x/?limit=999'), 50, 200)).toBe(200)
    expect(parseLimit(new URL('http://x/?limit=abc'), 50, 200)).toBe(50)
    expect(classifyWorkspaces(`${WORKSPACES_BASE}/w1`)).toEqual({
      kind: 'detail',
      idx: 'w1',
      allowed: ['GET', 'PUT', 'DELETE'],
      write: false,
    })
    expect(classifyWorkspaces(`${WORKSPACES_BASE}/w2/suggestions`)?.kind).toBe('suggestion')
    expect(classifyWorkspaces(`${WORKSPACES_BASE}/abc/tools/pin`)).toBeNull()
    expect(classifyWorkspaces('/api/tool-gateway/nope')).toBeNull()
  })
})

describe('v1.33 pool derive data domain', () => {
  it('keeps word tables usable through the split data module', () => {
    expect(STOPWORDS.has('the')).toBe(true)
    expect(RISKY_TERMS.has('delete')).toBe(true)
    expect(RISKY_TERMS.has('remove')).toBe(true)
    const tags = deriveUnmanagedTags(
      'delete_record',
      'Delete a record permanently',
      ['file'],
      DEFAULT_CONFIG as Config,
    )
    expect(tags).toContain('file')
    const keywords = deriveDescriptionKeywords('read_file', 'Read the record via shell')
    expect(keywords).toContain('record')
    expect(keywords).toContain('shell')
    expect(keywords).not.toContain('the')
    expect(keywords).not.toContain('via')
  })
})

describe('v1.33 config validate/types domain', () => {
  it('keeps config validation behavior and workspace picker boundaries', () => {
    expect(isRecord({ a: 1 })).toBe(true)
    expect(isRecord(null)).toBe(false)
    expect(isRecord([1])).toBe(false)
    const errors: string[] = []
    const ws = pickWorkspace(
      { enabled: true, storeDir: 'bad\u0000dir', maxWorkspaces: 1 },
      DEFAULT_CONFIG.workspace,
      'config.workspace',
      errors,
    )
    expect(ws.enabled).toBe(true)
    expect(ws.storeDir).toBe(DEFAULT_CONFIG.workspace.storeDir)
    expect(ws.maxWorkspaces).toBe(1)
    expect(errors.some((e) => e.includes('storeDir'))).toBe(true)
    const protoErrors: string[] = []
    pickWorkspace(
      JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>,
      DEFAULT_CONFIG.workspace,
      'config.workspace',
      protoErrors,
    )
    expect(protoErrors).toContain('config.workspace: forbidden key')
  })
})

describe('v1.33 workspace usage model domain', () => {
  it('re-exports pure usage helpers by reference and preserves sanitize/backoff semantics', () => {
    expect(dayKey).toBe(dayKeyDirect)
    expect(nextSuppress).toBe(nextSuppressDirect)
    expect(sanitizeRow).toBe(sanitizeRowDirect)
    expect(dayKey(0)).toBe('1970-01-01')
    expect(nextSuppress(0, 1000, 1)).toEqual({ strikes: 1, until: 1000 + 86_400_000 })
    expect(nextSuppress(2, 1000, 1)).toEqual({ strikes: 3, until: 1000 + 4 * 86_400_000 })
    expect(nextSuppress(999, 1000, 1)).toEqual({ strikes: 8, until: 1000 + 4 * 86_400_000 })
    expect(sanitizeRow({ calls: 3.9, sessions: ['a', 'a', '', 'b', 42, 'x'.repeat(40)] })).toEqual({
      calls: 3,
      sessions: ['a', 'b'],
    })
    expect(sanitizeRow({ calls: Number.NaN, sessions: [] })).toBeNull()
    expect(sanitizeRow({ calls: 1, sessions: ['x'.repeat(40)] })).toEqual({
      calls: 1,
      sessions: [],
    })
    expect(sanitizeRow(null)).toBeNull()
  })
})

describe('v1.33 host plugin owner collect/types domain', () => {
  it('re-exports collector helpers by reference and preserves normalization behavior', () => {
    expect(normalizePluginId).toBe(normalizePluginIdDirect)
    expect(stripComments).toBe(stripCommentsDirect)
    expect(normalizePluginId('@deepseek-ai/dsh-foo')).toBe('dsh-foo')
    expect(normalizePluginId('@acme/plugin-x/sub')).toBe('@acme/plugin-x')
    expect(normalizePluginId('cordis:foo')).toBe('')
    expect(normalizePluginId(42)).toBe('')
    expect(stripComments("a /* x */ 'b // c' // tail\nz")).toBe("a   'b // c' \nz")
  })
})
