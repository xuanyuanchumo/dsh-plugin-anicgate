import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { GatewayCore } from '../src/gateway/core.js'
import type { HostCapabilities } from '../src/host/adapter.js'
import { buildPoolGroups, filterPoolEntries, UNOWNED_GROUP_KEY } from '../src/client/pool-groups.js'
import type { PoolEntry, PoolPluginInfo } from '../src/client/types.js'

import { VALID_ICON } from './helpers/v119-fixture.js'

describe('pool plugin metadata grouping & filtering (v1.19)', () => {
  const entries: PoolEntry[] = [
    {
      name: 'read',
      managed: true,
      available: true,
      tokens: 10,
      tags: ['fs'],
      baseCandidate: false,
      state: 'active',
      pluginId: 'dsh-tool-fs',
    },
    {
      name: 'splash',
      managed: false,
      available: false,
      reasonCode: 'SERVICE_DOWN',
      tokens: null,
      tags: [],
      baseCandidate: false,
      state: 'manual',
      pluginId: null,
    },
    {
      name: 'free_search',
      managed: true,
      available: true,
      tokens: 5,
      tags: ['web'],
      baseCandidate: false,
      state: 'active',
      pluginId: 'dsh-free-search',
    },
    {
      name: 'glob',
      managed: true,
      available: true,
      tokens: 4,
      tags: ['fs'],
      baseCandidate: false,
      state: 'absent',
      pluginId: 'dsh-tool-fs',
    },
  ]
  const plugins: PoolPluginInfo[] = [
    {
      pluginId: 'dsh-free-search',
      title: { zh: '免费搜索', en: 'Free Search' },
      description: { zh: '联网搜索', en: 'Web search' },
      version: '1.4.1',
      enabled: true,
      phase: 'active',
      origin: 'installed',
      installed: true,
      toolCount: 1,
      availableCount: 1,
      managedCount: 1,
    },
    {
      pluginId: 'dsh-tool-fs',
      title: { zh: '文件工具', en: 'File Tools' },
      enabled: true,
      phase: 'active',
      origin: 'official',
      installed: false,
      toolCount: 2,
      availableCount: 2,
      managedCount: 2,
    },
  ]

  it('attaches plugin metadata to groups while keeping unowned groups last and stable', () => {
    const groups = buildPoolGroups(entries, plugins)
    expect(groups.map((g) => g.key)).toEqual(['dsh-free-search', 'dsh-tool-fs', UNOWNED_GROUP_KEY])
    const fs = groups.find((g) => g.key === 'dsh-tool-fs')!
    expect(fs.plugin?.title).toEqual({ zh: '文件工具', en: 'File Tools' })
    expect(fs.entries.map((e) => e.name)).toEqual(['glob', 'read'])
    expect(fs.counts).toEqual({ active: 1, suspended: 0, denied: 0, absent: 1, manual: 0 })
    expect(fs.availableCount).toBe(2)
    expect(fs.managedCount).toBe(2)
    const unowned = groups[groups.length - 1]!
    expect(unowned.pluginId).toBeNull()
    expect(unowned.plugin).toBeUndefined()
    expect(unowned.entries.map((e) => e.name)).toEqual(['splash'])
    // Map 形式与数组形式等价；无元数据时仍保持分组。
    expect(buildPoolGroups(entries, new Map(plugins.map((p) => [p.pluginId, p])))).toEqual(groups)
    expect(buildPoolGroups(entries, null).every((g) => g.plugin === undefined)).toBe(true)
  })

  it('filters by search query over tool and plugin metadata, state, and plugin key', () => {
    expect(filterPoolEntries(entries, plugins, {}).map((e) => e.name)).toEqual([
      'read',
      'splash',
      'free_search',
      'glob',
    ])
    expect(filterPoolEntries(entries, plugins, { q: '免费' }).map((e) => e.name)).toEqual([
      'free_search',
    ])
    expect(filterPoolEntries(entries, plugins, { q: 'file tools' }).map((e) => e.name)).toEqual([
      'read',
      'glob',
    ])
    expect(filterPoolEntries(entries, plugins, { q: '1.4.1' }).map((e) => e.name)).toEqual([
      'free_search',
    ])
    expect(filterPoolEntries(entries, plugins, { q: 'WEB SEARCH' }).map((e) => e.name)).toEqual([
      'free_search',
    ])
    expect(filterPoolEntries(entries, plugins, { state: 'manual' }).map((e) => e.name)).toEqual([
      'splash',
    ])
    expect(
      filterPoolEntries(entries, plugins, { pluginKey: 'dsh-tool-fs' }).map((e) => e.name),
    ).toEqual(['read', 'glob'])
    expect(
      filterPoolEntries(entries, plugins, { pluginKey: UNOWNED_GROUP_KEY }).map((e) => e.name),
    ).toEqual(['splash'])
    expect(
      filterPoolEntries(entries, plugins, { state: 'active', pluginKey: 'dsh-free-search' }).map(
        (e) => e.name,
      ),
    ).toEqual(['free_search'])
    expect(filterPoolEntries(entries, plugins, { pluginKey: 'missing' })).toEqual([])
    expect(filterPoolEntries(entries, null, { q: 'dsh-tool-fs' }).map((e) => e.name)).toEqual([
      'read',
      'glob',
    ])
  })
})

describe('GatewayCore poolPlugins catalog snapshot (v1.19)', () => {
  it('merges catalog metadata with live pool counts and degrades when catalog resets', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v119-'))
    const caps: HostCapabilities = {
      restrict: true,
      guard: true,
      preExecute: true,
      toolsChange: false,
      preStep: false,
      getAll: true,
      schemas: false,
      rootRead: false,
      deferLoading: false,
      tokenCounter: false,
      webServer: false,
      workingDirectory: false,
    }
    const core = new GatewayCore({
      config: { enabled: true },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: caps,
      toolsSource: () => [
        { name: 'read', description: 'read file', parameters: {}, pluginId: 'dsh-tool-fs' },
        { name: 'glob', description: 'glob files', parameters: {}, pluginId: 'dsh-tool-fs' },
        {
          name: 'free_search',
          description: 'web search',
          parameters: {},
          pluginId: 'dsh-free-search',
        },
        { name: 'mystery', description: 'unknown tool', parameters: {} },
      ],
      now: () => 1_700_000_000_000,
    })
    try {
      core.refreshPoolFromTools()
      core.setHostPluginCatalog({
        supported: true,
        sources: ['pluginInventory', 'bundles', 'evil'],
        capturedAt: 1234,
        totalHostPlugins: 6,
        activeHostPlugins: 3,
        installedHostPlugins: 2,
        plugins: [
          {
            pluginId: 'dsh-tool-fs',
            title: { zh: '文件工具', en: 'File Tools' },
            description: { zh: '读写文件' },
            version: '0.3.0',
            icon: VALID_ICON,
            enabled: true,
            phase: 'active',
            origin: 'official',
            installed: false,
          },
          {
            pluginId: 'dsh-free-search',
            title: { zh: '免费搜索', en: 'Free Search' },
            description: { zh: '联网搜索' },
            version: '1.4.1',
            icon: 'javascript:alert(1)',
            enabled: true,
            phase: 'active',
            origin: 'installed',
            installed: true,
            presets: ['default'],
          },
          {
            pluginId: 'dsh-plugin-empty',
            title: { en: 'Empty Plugin' },
            enabled: true,
            phase: null,
            origin: 'installed',
            installed: true,
          },
          {
            pluginId: 'dsh-tool-unused',
            title: { en: 'Unused Official' },
            enabled: true,
            phase: 'active',
            origin: 'official',
            installed: false,
          },
          {
            pluginId: 'dsh-tool-failed',
            title: { en: 'Failed Official' },
            enabled: false,
            phase: 'failed',
            origin: 'official',
            installed: false,
          },
          {
            pluginId: 'dsh-plugin-empty',
            title: { en: 'Duplicate' },
            enabled: true,
            phase: null,
            origin: 'installed',
            installed: true,
          },
        ],
      })
      const env = core.poolPlugins()
      expect(env.supported).toBe(true)
      expect(env.sources).toEqual(['pluginInventory', 'bundles'])
      expect(env.capturedAt).toBe(1234)
      expect(env.hostPluginTotal).toBe(6)
      expect(env.hostPluginActive).toBe(3)
      expect(env.hostPluginInstalled).toBe(2)
      expect(env.unownedCount).toBe(1)
      expect(env.plugins.map((p) => p.pluginId)).toEqual([
        'dsh-free-search',
        'dsh-plugin-empty',
        'dsh-tool-fs',
      ])
      const fs = env.plugins.find((p) => p.pluginId === 'dsh-tool-fs')!
      expect(fs.title).toEqual({ zh: '文件工具', en: 'File Tools' })
      expect(fs.icon).toBe(VALID_ICON)
      expect(fs.version).toBe('0.3.0')
      expect(fs.origin).toBe('official')
      expect(fs.toolCount).toBe(2)
      expect(fs.availableCount).toBe(2)
      expect(fs.managedCount).toBe(0)
      const free = env.plugins.find((p) => p.pluginId === 'dsh-free-search')!
      expect(free.icon).toBeUndefined()
      expect(free.presets).toEqual(['default'])
      expect(free.installed).toBe(true)
      expect(free.toolCount).toBe(1)
      const empty = env.plugins.find((p) => p.pluginId === 'dsh-plugin-empty')!
      expect(empty.title).toEqual({ en: 'Empty Plugin' })
      expect(empty.toolCount).toBe(0)

      // 重置目录后：工具分组仍以合成 runtime 条目展示，宿主未暴露清单时降级。
      core.setHostPluginCatalog(null)
      const degraded = core.poolPlugins()
      expect(degraded.supported).toBe(false)
      expect(degraded.sources).toEqual([])
      expect(degraded.unownedCount).toBe(1)
      expect(degraded.plugins.map((p) => [p.pluginId, p.title.en, p.origin, p.toolCount])).toEqual([
        ['dsh-free-search', 'dsh-free-search', 'runtime', 1],
        ['dsh-tool-fs', 'dsh-tool-fs', 'runtime', 2],
      ])
    } finally {
      await core.dispose()
      rmSync(home, { recursive: true, force: true })
    }
  })
})
