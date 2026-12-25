import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { API_VERSION, CONTRACTS_SCHEMA_VERSION } from '../src/contracts.js'
import {
  STATE_ORDER,
  localizedPluginText,
  originKind,
  pluginTitle,
  stateKind,
} from '../src/client/pages/pool/model.js'
import { PoolGroupSection, PoolRow } from '../src/client/pages/pool/parts.js'
import {
  PoolCatalogBar,
  PoolGroupControls,
  PoolNeedSession,
  PoolToolbar,
} from '../src/client/pages/pool/toolbar.js'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
const lineCount = (rel: string): number => read(rel).split(/\r?\n/).length

describe('v1.35 fifth-round common-standard Pool page split governance', () => {
  it('keeps Pool page modules below common line ceilings and exports components', () => {
    expect(lineCount('src/client/pages/Pool.ts')).toBeLessThanOrEqual(500)
    expect(lineCount('src/client/pages/pool/model.ts')).toBeLessThanOrEqual(60)
    expect(lineCount('src/client/pages/pool/parts.ts')).toBeLessThanOrEqual(330)
    expect(lineCount('src/client/pages/pool/toolbar.ts')).toBeLessThanOrEqual(210)
    expect(typeof PoolRow).toBe('function')
    expect(typeof PoolGroupSection).toBe('function')
    expect(typeof PoolToolbar).toBe('function')
    expect(typeof PoolCatalogBar).toBe('function')
    expect(typeof PoolGroupControls).toBe('function')
    expect(typeof PoolNeedSession).toBe('function')
  })

  it('removes moved implementations from Pool.ts while keeping page composition', () => {
    const page = read('src/client/pages/Pool.ts')
    expect(page).toContain("from './pool/model.js'")
    expect(page).toContain("from './pool/parts.js'")
    expect(page).toContain("from './pool/toolbar.js'")
    expect(page).toContain('h(PoolRow, {')
    expect(page).toContain('h(PoolGroupSection, {')
    expect(page).toContain('h(PoolToolbar, {')
    expect(page).toContain('h(PoolCatalogBar, {')
    expect(page).toContain('h(PoolGroupControls, {')
    expect(page).toContain('h(PoolNeedSession, {')
    expect(page).not.toContain('function stateKind(')
    expect(page).not.toContain('const renderGroup =')
    expect(page).not.toContain("className: 'tg-pool-catalog-bar'")
    const parts = read('src/client/pages/pool/parts.ts')
    expect(parts).toContain('export function PoolRow')
    expect(parts).toContain('export function PoolGroupSection')
    expect(parts).toContain("className: 'tg-pool-group'")
    const toolbar = read('src/client/pages/pool/toolbar.ts')
    expect(toolbar).toContain('export function PoolToolbar')
    expect(toolbar).toContain('export function PoolCatalogBar')
    expect(toolbar).toContain('export function PoolGroupControls')
    expect(toolbar).toContain('export function PoolNeedSession')
  })

  it('keeps version and contract schema strings in sync for 1.35.0', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version: string }
    expect(pkg.version).toBe('1.35.0')
    expect(manifest.version).toBe('1.35.0')
    expect(API_VERSION).toBe('1.35.0')
    expect(CONTRACTS_SCHEMA_VERSION).toBe(1)
    expect(read('src/contracts/diagnostics.ts')).toContain("API_VERSION = '1.35.0'")
    expect(read('src/gateway/core.ts')).toContain("const VERSION = '1.35.0'")
  })
})

describe('v1.35 Pool page pure model domain', () => {
  it('maps states and origins to stable badge kinds', () => {
    expect(STATE_ORDER).toEqual(['active', 'manual', 'suspended', 'denied', 'absent'])
    expect(stateKind('active')).toBe('success')
    expect(stateKind('suspended')).toBe('warning')
    expect(stateKind('denied')).toBe('danger')
    expect(stateKind('manual')).toBe('info')
    expect(stateKind('absent')).toBe('muted')
    expect(originKind('official')).toBe('info')
    expect(originKind('installed')).toBe('success')
    expect(originKind('preset')).toBe('muted')
    expect(originKind('runtime')).toBe('warning')
  })

  it('localizes plugin text with locale preference and fallback', () => {
    expect(localizedPluginText(undefined, 'zh')).toBe('')
    expect(localizedPluginText({ zh: '中文', en: 'English' }, 'zh')).toBe('中文')
    expect(localizedPluginText({ zh: '中文', en: 'English' }, 'en')).toBe('English')
    expect(localizedPluginText({ zh: '中文' }, 'en')).toBe('中文')
    expect(localizedPluginText({ en: 'English' }, 'zh')).toBe('English')
    expect(pluginTitle(undefined, 'fallback', 'zh')).toBe('fallback')
    expect(pluginTitle({ title: { zh: '' }, pluginId: 'p' } as never, 'fallback', 'zh')).toBe(
      'fallback',
    )
    expect(pluginTitle({ title: { zh: '标题' }, pluginId: 'p' } as never, 'fallback', 'zh')).toBe(
      '标题',
    )
  })
})
