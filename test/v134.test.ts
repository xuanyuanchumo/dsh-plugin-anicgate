import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { API_VERSION, CONTRACTS_SCHEMA_VERSION } from '../src/contracts.js'
import type { AuditEvent } from '../src/types.js'
import {
  ACTORS,
  RANGE_MS,
  TIME_RANGES,
  eventDetailText,
  filterParams,
  formatIso,
  formatTime,
  type Filters,
} from '../src/client/pages/audit/model.js'
import { AuditFilterBar, AuditStats } from '../src/client/pages/audit/filter-bar.js'
import { ConfigForm } from '../src/client/pages/config/form.js'
import { OverviewView } from '../src/client/pages/overview/view.js'
import { BudgetCard, StabilityCard } from '../src/client/pages/overview/budget.js'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
const lineCount = (rel: string): number => read(rel).split(/\r?\n/).length

describe('v1.34 fourth-round common-standard client page split governance', () => {
  it('keeps split client page modules below common line ceilings and preserves exports', () => {
    expect(lineCount('src/client/pages/Audit.ts')).toBeLessThanOrEqual(380)
    expect(lineCount('src/client/pages/audit/model.ts')).toBeLessThanOrEqual(80)
    expect(lineCount('src/client/pages/audit/filter-bar.ts')).toBeLessThanOrEqual(260)
    expect(lineCount('src/client/pages/Config.ts')).toBeLessThanOrEqual(300)
    expect(lineCount('src/client/pages/config/form.ts')).toBeLessThanOrEqual(450)
    expect(lineCount('src/client/pages/Overview.ts')).toBeLessThanOrEqual(80)
    expect(lineCount('src/client/pages/overview/view.ts')).toBeLessThanOrEqual(380)
    expect(lineCount('src/client/pages/overview/budget.ts')).toBeLessThanOrEqual(300)

    expect(typeof AuditFilterBar).toBe('function')
    expect(typeof AuditStats).toBe('function')
    expect(typeof ConfigForm).toBe('function')
    expect(typeof OverviewView).toBe('function')
    expect(typeof BudgetCard).toBe('function')
    expect(typeof StabilityCard).toBe('function')
  })

  it('removes moved implementations from original pages while keeping page composition', () => {
    const audit = read('src/client/pages/Audit.ts')
    expect(audit).toContain("from './audit/model.js'")
    expect(audit).toContain("from './audit/filter-bar.js'")
    expect(audit).toContain('h(AuditStats, { result })')
    expect(audit).toContain('h(AuditFilterBar, {')
    expect(audit).not.toContain('const TIME_RANGES =')
    expect(audit).not.toContain("className: 'tg-audit-filters'")
    expect(read('src/client/pages/audit/model.ts')).toContain('export function filterParams')
    expect(read('src/client/pages/audit/filter-bar.ts')).toContain('export function AuditStats')
    expect(read('src/client/pages/audit/filter-bar.ts')).toContain('export function AuditFilterBar')

    const config = read('src/client/pages/Config.ts')
    expect(config).toContain("from './config/form.js'")
    expect(config).toContain('h(ConfigForm, {')
    expect(config).not.toContain('const boolField =')
    expect(config).not.toContain("className: 'tg-form-grid'")
    const form = read('src/client/pages/config/form.ts')
    expect(form).toContain('export function ConfigForm')
    expect(form).toContain("className: 'tg-form-grid'")
    expect(form).toContain("boolField('presetToolsetBaseEnabled', 'presetToolsetBaseEnabled')")
    expect(config).toContain("className: 'tg-savebar'")

    const overview = read('src/client/pages/Overview.ts')
    expect(overview).toContain("from './overview/view.js'")
    expect(overview).toContain('h(OverviewView, {')
    expect(overview).not.toContain('const CAP_KEYS')
    expect(overview).not.toContain("className: 'tg-grid'")
    const view = read('src/client/pages/overview/view.ts')
    expect(view).toContain('export function OverviewView')
    expect(view).toContain('h(BudgetCard, {')
    expect(view).toContain('h(StabilityCard, {')
    const budget = read('src/client/pages/overview/budget.ts')
    expect(budget).toContain('export function BudgetCard')
    expect(budget).toContain('export function StabilityCard')
    expect(budget).toContain('gateway.overview.budget')
    expect(budget).toContain('gateway.overview.stability')
  })

  it('keeps version and contract schema strings in sync for 1.37.0', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version: string }
    expect(pkg.version).toBe('1.37.0')
    expect(manifest.version).toBe('1.37.0')
    expect(API_VERSION).toBe('1.37.0')
    expect(CONTRACTS_SCHEMA_VERSION).toBe(1)
    expect(read('src/contracts/diagnostics.ts')).toContain("API_VERSION = '1.37.0'")
    expect(read('src/gateway/core.ts')).toContain("const VERSION = '1.37.0'")
  })
})

describe('v1.34 audit model pure domain', () => {
  it('builds trimmed filter params and derives since only for relative ranges', () => {
    const base: Filters = {
      kind: '  tool.call ',
      tool: ' read_file ',
      actor: 'guard',
      workspace: 'w1',
      reasonCode: 'DENIED',
      q: '  hello ',
      timeRange: 'all',
    }
    const all = filterParams(base)
    expect(all.get('kind')).toBe('tool.call')
    expect(all.get('tool')).toBe('read_file')
    expect(all.get('actor')).toBe('guard')
    expect(all.get('workspace')).toBe('w1')
    expect(all.get('reasonCode')).toBe('DENIED')
    expect(all.get('q')).toBe('hello')
    expect(all.has('since')).toBe(false)

    const now = Date.now()
    const ranged = filterParams({ ...base, kind: ' ', tool: '', q: ' ', timeRange: '15m' })
    const since = Number(ranged.get('since'))
    expect(ranged.has('kind')).toBe(false)
    expect(ranged.has('tool')).toBe(false)
    expect(ranged.has('q')).toBe(false)
    expect(ranged.has('actor')).toBe(true)
    expect(since).toBeGreaterThanOrEqual(now - RANGE_MS['15m'] - 2000)
    expect(since).toBeLessThanOrEqual(Date.now() - RANGE_MS['15m'] + 2000)
  })

  it('formats audit details, timestamps and range tables deterministically', () => {
    expect(TIME_RANGES).toEqual(['all', '15m', '1h', '24h', '7d', '30d'])
    expect(ACTORS).toEqual(['policy', 'user', 'guard', 'system'])
    expect(RANGE_MS['30d']).toBe(30 * 24 * 60 * 60_000)
    expect(eventDetailText({ detail: undefined } as AuditEvent)).toBe('—')
    expect(eventDetailText({ detail: {} } as AuditEvent)).toBe('—')
    expect(
      eventDetailText({
        detail: { tool: 'read_file', count: 2, ok: true },
      } as unknown as AuditEvent),
    ).toBe('tool=read_file count=2 ok=true')
    expect(formatIso(0)).toBe('1970-01-01T00:00:00.000Z')
    expect(typeof formatTime(0)).toBe('string')
    expect(formatTime(0).length).toBeGreaterThan(0)
  })
})
