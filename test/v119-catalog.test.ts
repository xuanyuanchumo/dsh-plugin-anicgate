import { describe, expect, it } from 'vitest'

import {
  collectHostPluginCatalog,
  emptyHostPluginCatalog,
  readLocalizedPluginText,
  resolveHostCatalogSources,
  sanitizeHostPluginCatalog,
  sanitizePluginIcon,
} from '../src/host/plugin-catalog.js'
import { type HostLoaderEntryLike } from '../src/host/plugin-owners.js'

import { VALID_ICON } from './helpers/v119-fixture.js'

describe('host plugin catalog (v1.19)', () => {
  it('normalizes localized text, icons, versions, and rejects unsafe values', () => {
    expect(readLocalizedPluginText('  Hello\nWorld  ', 80)).toEqual({ en: 'Hello World' })
    expect(readLocalizedPluginText(undefined, 80)).toBeUndefined()
    expect(readLocalizedPluginText({ zh: ' 文件\n工具 ', en: 'x'.repeat(50) }, 12)).toEqual({
      zh: '文件 工具',
      en: `${'x'.repeat(11)}…`,
    })
    expect(readLocalizedPluginText({ 'zh-CN': '中文', 'en-US': 'English' }, 80)).toEqual({
      zh: '中文',
      en: 'English',
    })
    expect(readLocalizedPluginText({ fr: 'Bonjour' }, 80)).toEqual({ en: 'Bonjour' })
    expect(readLocalizedPluginText({ zh: '\u0000\u0001  ' }, 80)).toBeUndefined()
    expect(readLocalizedPluginText(42, 80)).toBeUndefined()

    expect(sanitizePluginIcon(VALID_ICON)).toBe(VALID_ICON)
    expect(sanitizePluginIcon('data:image/png;base64,iVBORw0KGgo=')).toBeTruthy()
    expect(sanitizePluginIcon('javascript:alert(1)')).toBeUndefined()
    expect(sanitizePluginIcon('data:text/html;base64,PHNjcmlwdD4=')).toBeUndefined()
    expect(sanitizePluginIcon('data:image/svg+xml,<svg onload=alert(1)>')).toBeUndefined()
    expect(sanitizePluginIcon(`data:image/png;base64,${'A'.repeat(24_576)}`)).toBeUndefined()
    expect(sanitizePluginIcon(12)).toBeUndefined()
  })

  it('resolves optional host services with get(false) and direct-property fallback', () => {
    const inventory = { list: async () => ({ entries: [] }) }
    const manager = { listBundles: async () => [] }
    const loader = { entries: () => [] }
    const viaGet = resolveHostCatalogSources({
      get(name: string) {
        if (name === 'pluginInventory') return inventory
        if (name === 'pluginManager') return manager
        if (name === 'loader') return loader
        return undefined
      },
    })
    expect(viaGet.pluginInventory).toBe(inventory)
    expect(viaGet.pluginManager).toBe(manager)
    expect(viaGet.loader).toBe(loader)

    const viaDirect = resolveHostCatalogSources({
      get() {
        throw new Error('optional service unavailable')
      },
      pluginInventory: inventory,
      pluginManager: { listBundles: 1 },
      loader,
    })
    expect(viaDirect.pluginInventory).toBe(inventory)
    expect(viaDirect.pluginManager).toBeNull()
    expect(viaDirect.loader).toBe(loader)
    expect(resolveHostCatalogSources({})).toEqual({
      pluginInventory: null,
      pluginManager: null,
      loader: null,
    })
  })

  it('merges loader, inventory, preset rows, and installed bundles without leaking local paths', async () => {
    const presetRows = Array.from({ length: 10 }, (_, i) => ({
      moduleName: '@acme/dsh-preset-only',
      enabled: true,
      fiberPhase: 'active',
      meta: { title: { zh: '预设工具', en: 'Preset Tools' } },
      preset: i,
    }))
    const snapshot = {
      entries: [
        { group: true, moduleName: 'group-x' },
        { moduleName: 'cordis:core', enabled: true },
        {
          moduleName: '@deepseek-ai/dsh-tool-fs',
          enabled: true,
          fiberPhase: 'active',
          meta: {
            title: { zh: '文件工具', en: 'File Tools' },
            description: { zh: '读写文件', en: 'File operations' },
            icon: VALID_ICON,
          },
        },
        {
          moduleName: 'dsh-free-search',
          enabled: true,
          fiberPhase: 'active',
          meta: { title: { zh: '免费搜索' } },
        },
        {
          moduleName: '@acme/dsh-hidden',
          enabled: false,
          fiberPhase: 'failed',
          meta: { title: 'Hidden' },
        },
      ],
      agentPresets: [
        {
          id: 'default',
          rows: [
            {
              moduleName: '@acme/dsh-preset-only',
              enabled: true,
              fiberPhase: 'active',
              meta: { title: { zh: '预设工具', en: 'Preset Tools' } },
            },
          ],
        },
        ...Array.from({ length: 10 }, (_, i) => ({
          id: `preset-${i}`,
          rows: [{ moduleName: 'dsh-many-presets', enabled: true, fiberPhase: 'active' }],
        })),
        { id: 'broken', broken: 'parse error', rows: presetRows },
      ],
    }
    const bundles = [
      {
        name: '@deepseek-ai/dsh-tool-web',
        official: true,
        installed: false,
        version: '9.9.9',
        description: 'Offline official catalog entry',
      },
      {
        name: '@deepseek-ai/dsh-tool-fs',
        official: true,
        installed: true,
        enabled: true,
        version: '0.3.0',
        description: 'Official fs bundle',
      },
      {
        name: 'dsh-plugin-dev-kb',
        official: false,
        installed: true,
        enabled: true,
        version: '1.9.0',
        description: 'Plugin development knowledge base',
        meta: { title: { zh: '插件开发知识库', en: 'Plugin Dev KB' }, icon: VALID_ICON },
        source: 'link:C:/Users/secret/private/plugin-path',
      },
      {
        name: '@acme/dsh-preset-only',
        official: false,
        installed: true,
        enabled: true,
        version: '2.0.0',
      },
      {
        name: 'dsh-free-search',
        official: false,
        installed: false,
        version: '1.4.1',
        description: 'Free web search',
      },
      { name: 'cordis:internal', official: false, installed: true },
    ]
    const loaderEntries: HostLoaderEntryLike[] = [
      { options: { id: 'lf', name: 'dsh-loader-fallback' } },
      { options: { id: 'ld', name: 'dsh-loader-disabled' }, disabled: true },
      { options: { id: 'fs-loader', name: '@deepseek-ai/dsh-tool-fs' } },
      { options: { id: 'grp', name: 'group-y', group: true } },
    ]
    const catalog = await collectHostPluginCatalog(
      {
        pluginInventory: { list: async () => snapshot },
        pluginManager: { listBundles: async () => bundles },
        loader: { entries: () => loaderEntries },
      },
      { now: 1_700_000_000_000 },
    )
    expect(catalog.supported).toBe(true)
    expect(catalog.sources).toEqual(['loader', 'pluginInventory', 'bundles'])
    expect(catalog.capturedAt).toBe(1_700_000_000_000)
    const byId = new Map(catalog.plugins.map((p) => [p.pluginId, p]))
    // cordis:* 非包名与分组节点被忽略；离线未安装官方 bundle 不进入目录。
    expect(byId.has('cordis:core')).toBe(false)
    expect(byId.has('cordis:internal')).toBe(false)
    expect(byId.has('group-x')).toBe(false)
    expect(byId.has('dsh-tool-web')).toBe(false)

    const fs = byId.get('dsh-tool-fs')!
    // loader 占位标题不能遮蔽后续 inventory 提供的英文标题。
    expect(fs.title).toEqual({ zh: '文件工具', en: 'File Tools' })
    expect(fs.description).toEqual({ zh: '读写文件', en: 'File operations' })
    expect(fs.icon).toBe(VALID_ICON)
    expect(fs.version).toBe('0.3.0')
    expect(fs.phase).toBe('active')
    expect(fs.origin).toBe('official')
    expect(fs.installed).toBe(false)

    const loaderFallback = byId.get('dsh-loader-fallback')!
    expect(loaderFallback.title).toEqual({ en: 'dsh-loader-fallback' })
    expect(loaderFallback.enabled).toBe(true)
    expect(loaderFallback.origin).toBe('runtime')
    expect(byId.get('dsh-loader-disabled')?.enabled).toBe(false)

    const devKb = byId.get('dsh-plugin-dev-kb')!
    expect(devKb.origin).toBe('installed')
    expect(devKb.installed).toBe(true)
    expect(devKb.version).toBe('1.9.0')
    expect(devKb.title).toEqual({ zh: '插件开发知识库', en: 'Plugin Dev KB' })
    expect(devKb.icon).toBe(VALID_ICON)
    // bundle.source 本地安装路径绝不进入输出。
    expect(JSON.stringify(catalog)).not.toContain('secret')
    expect(JSON.stringify(catalog)).not.toContain('link:')

    const presetOnly = byId.get('@acme/dsh-preset-only')!
    expect(presetOnly.presets).toEqual(['default'])
    expect(presetOnly.origin).toBe('installed')
    expect(presetOnly.version).toBe('2.0.0')
    expect(presetOnly.title).toEqual({ zh: '预设工具', en: 'Preset Tools' })

    expect(byId.get('dsh-many-presets')?.presets).toHaveLength(8)
    expect(byId.get('dsh-broken-preset')).toBeUndefined()
    expect(byId.get('dsh-many-presets')?.origin).toBe('preset')

    const freeSearch = byId.get('dsh-free-search')!
    expect(freeSearch.origin).toBe('runtime')
    expect(freeSearch.installed).toBe(false)
    expect(freeSearch.phase).toBe('active')
    expect(freeSearch.title).toEqual({ zh: '免费搜索' })
    expect(freeSearch.description).toEqual({ en: 'Free web search' })

    const hidden = byId.get('@acme/dsh-hidden')!
    expect(hidden.enabled).toBe(false)
    expect(hidden.phase).toBe('failed')
    expect(catalog.installedHostPlugins).toBe(2)
    expect(catalog.totalHostPlugins).toBe(catalog.plugins.length)
    expect(catalog.plugins.map((p) => p.pluginId)).toEqual([...byId.keys()].sort())
  })

  it('fails soft on missing, throwing, or hanging sources and enforces record/corpus limits', async () => {
    expect(await collectHostPluginCatalog(null, { now: 42 })).toEqual({
      supported: false,
      sources: [],
      capturedAt: 42,
      totalHostPlugins: 0,
      activeHostPlugins: 0,
      installedHostPlugins: 0,
      plugins: [],
    })
    expect(emptyHostPluginCatalog(7).capturedAt).toBe(7)

    const started = Date.now()
    const timeoutCatalog = await collectHostPluginCatalog(
      {
        pluginInventory: { list: () => new Promise(() => {}) },
        pluginManager: {
          listBundles: async () => {
            throw new Error('boom')
          },
        },
        loader: {
          entries: () => [{ options: { name: 'dsh-loader-only' } }],
        },
      },
      { timeoutMs: 25, now: 123 },
    )
    expect(Date.now() - started).toBeLessThan(1000)
    expect(timeoutCatalog.capturedAt).toBe(123)
    expect(timeoutCatalog.sources).toEqual(['loader'])
    expect(timeoutCatalog.plugins.map((p) => p.pluginId)).toEqual(['dsh-loader-only'])

    const throwing = await collectHostPluginCatalog({
      pluginInventory: {
        list() {
          throw new Error('sync throw')
        },
      },
      pluginManager: { listBundles: () => Promise.reject(new Error('reject')) },
      loader: {
        entries() {
          throw new Error('loader throw')
        },
      },
    })
    expect(throwing.supported).toBe(false)
    expect(throwing.plugins).toEqual([])

    const many = Array.from({ length: 650 }, (_, i) => ({
      moduleName: `dsh-cap-${i}`,
      enabled: true,
      meta: i === 0 ? { icon: `data:image/png;base64,${'A'.repeat(30_000)}` } : undefined,
    }))
    const capped = await collectHostPluginCatalog({
      pluginInventory: { list: async () => ({ entries: many }) },
    })
    expect(capped.plugins).toHaveLength(600)
    expect(capped.plugins.find((p) => p.pluginId === 'dsh-cap-0')?.icon).toBeUndefined()
    expect(capped.totalHostPlugins).toBe(600)
  })

  it('re-sanitizes catalog snapshots before they enter GatewayCore state', () => {
    const dirty = {
      supported: true,
      sources: ['pluginInventory', 'evil', 'pluginInventory'],
      capturedAt: -5,
      totalHostPlugins: 99_999_999,
      activeHostPlugins: Number.NaN,
      installedHostPlugins: 1.8,
      plugins: [
        {
          pluginId: '@deepseek-ai/dsh-tool-fs',
          title: { zh: ' 文件 ', en: 'Files' },
          icon: 'javascript:alert(1)',
          origin: 'evil',
          phase: 'weird',
          enabled: false,
          installed: true,
          version: 'bad version!',
          presets: ['p1', 'p1', 'p2'],
        },
        { pluginId: 'dsh-tool-fs', title: { en: 'duplicate' } },
        { pluginId: 'cordis:core', title: 'nope' },
        {
          pluginId: 'dsh-plugin-dev-kb',
          title: 'Dev KB',
          icon: VALID_ICON,
          version: '1.9.0',
          origin: 'installed',
          installed: true,
          phase: 'active',
        },
      ],
    }
    const clean = sanitizeHostPluginCatalog(dirty)
    expect(clean.supported).toBe(true)
    expect(clean.sources).toEqual(['pluginInventory'])
    expect(clean.capturedAt).toBe(0)
    expect(clean.totalHostPlugins).toBe(1_000_000)
    expect(clean.activeHostPlugins).toBe(0)
    expect(clean.installedHostPlugins).toBe(1)
    expect(clean.plugins.map((p) => p.pluginId)).toEqual(['dsh-plugin-dev-kb', 'dsh-tool-fs'])
    const fs = clean.plugins.find((p) => p.pluginId === 'dsh-tool-fs')!
    expect(fs.title).toEqual({ zh: '文件', en: 'Files' })
    expect(fs.icon).toBeUndefined()
    expect(fs.origin).toBe('runtime')
    expect(fs.phase).toBeNull()
    expect(fs.enabled).toBe(false)
    expect(fs.version).toBeUndefined()
    expect(fs.presets).toEqual(['p1', 'p2'])
    const devKb = clean.plugins.find((p) => p.pluginId === 'dsh-plugin-dev-kb')!
    expect(devKb.icon).toBe(VALID_ICON)
    expect(devKb.origin).toBe('installed')
    expect(devKb.phase).toBe('active')
    expect(
      sanitizeHostPluginCatalog({ supported: true, sources: ['evil'], plugins: [] }).supported,
    ).toBe(false)
    expect(sanitizeHostPluginCatalog(null)).toEqual(emptyHostPluginCatalog())
    expect(sanitizeHostPluginCatalog('x')).toEqual(emptyHostPluginCatalog())
  })
})
