import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectHostToolDefs } from '../src/host/tool-scopes.js'
import {
  attributeToolOwners,
  buildPluginOwnerCandidates,
  containsIdentifier,
  normalizePluginId,
  resolveHostOwnershipSources,
  resolveHostToolOwners,
  type HostLoaderEntryLike,
} from '../src/host/plugin-owners.js'

describe('dynamic plugin ownership (v1.18)', () => {
  it('normalizes official/third-party package names and rejects non-packages', () => {
    expect(normalizePluginId('@deepseek-ai/dsh-tool-fs')).toBe('dsh-tool-fs')
    expect(normalizePluginId('@acme/dsh-kit')).toBe('@acme/dsh-kit')
    expect(normalizePluginId('dsh-free-search')).toBe('dsh-free-search')
    expect(normalizePluginId('dsh-free-search/lib/index.js')).toBe('dsh-free-search')
    expect(normalizePluginId('cordis:tools')).toBe('')
    expect(normalizePluginId('C:/plugins/foo')).toBe('')
    expect(normalizePluginId('@scope-only')).toBe('')
    expect(normalizePluginId(null)).toBe('')
  })

  it('matches exact identifiers only on identifier boundaries', () => {
    expect(containsIdentifier("register('cache_search', fn)", 'cache_search')).toBe(true)
    expect(containsIdentifier('const cache_search_v2 = 1', 'cache_search')).toBe(false)
    expect(containsIdentifier('thread_read', 'read')).toBe(false)
    expect(containsIdentifier('read()', 'read')).toBe(true)
    expect(containsIdentifier('', 'read')).toBe(false)
  })

  it('merges entry/registry fibers once (by object and uid), keeps namespace once, and tolerates effect cycles', () => {
    const effect: { label: string; children?: unknown[] } = { label: 'tools.register()' }
    effect.children = [effect, { label: 'acme: register tool_alpha' }]
    const entry: HostLoaderEntryLike = { options: { id: 'acme-entry', name: '@acme/dsh-demo' } }
    const root = {
      uid: 10,
      runtime: {
        callback: function rootCallback() {
          return 'tool_alpha'
        },
      },
      entry,
      getEffects: () => [effect],
    }
    const rootClone = {
      uid: 10,
      runtime: {
        callback: function rootCallbackClone() {
          return 'tool_alpha_duplicate'
        },
      },
      entry,
      getEffects: () => [effect],
    }
    const child = {
      uid: 11,
      runtime: {
        callback: function childCallback() {
          return 'tool_beta'
        },
      },
      entry,
      getEffects: () => [],
    }
    entry.fiber = root
    entry.moduleNamespace = {
      alpha: function exportedAlpha() {
        return 'tool_alpha'
      },
    }
    const candidates = buildPluginOwnerCandidates(
      [entry],
      [{ fibers: [rootClone, root, child, child] }],
    )
    expect(candidates).toHaveLength(1)
    const c = candidates[0]!
    expect(c.pluginId).toBe('@acme/dsh-demo')
    // 根 fiber 被 loader 与 registry 以不同包装对象重复暴露时，只统计一次注册标签。
    expect(c.registerCount).toBe(1)
    expect(c.labels).toContain('acme: register tool_alpha')
    expect(c.corpus).toContain('exportedAlpha')
    expect(c.corpus).toContain('childCallback')
    expect(c.corpus).not.toContain('rootCallbackClone')
  })

  it('includes the gateway candidate for self attribution, skips non-packages, and caps candidates/resources', () => {
    const self: HostLoaderEntryLike = {
      options: { id: 'dsh-plugin-anicgate', name: 'dsh-plugin-anicgate' },
    }
    const internal: HostLoaderEntryLike = { options: { id: 'core', name: 'cordis:core' } }
    const many: HostLoaderEntryLike[] = []
    for (let i = 0; i < 420; i += 1) {
      many.push({ options: { id: `p${i}`, name: `@acme/dsh-p${i}` } })
    }
    const list = buildPluginOwnerCandidates([self, internal, ...many])
    expect(list.some((x) => x.pluginId === 'dsh-plugin-anicgate')).toBe(true)
    expect(list.some((x) => x.pluginId === 'cordis:core')).toBe(false)
    expect(list).toHaveLength(400)

    const ns: Record<string, () => void> = {}
    for (let i = 0; i < 40_000; i += 1) ns[`f${i}`] = function f() {}
    const big = buildPluginOwnerCandidates([
      {
        options: { id: 'big', name: 'dsh-big' },
        moduleNamespace: ns,
        fiber: { uid: 1, getEffects: () => [] },
      },
    ])[0]!
    expect(big.corpus.length).toBe(600_001)
  })

  it('attributes by label, source, description, prefix, and resolves multi-source ties by prefix', () => {
    const candidates = [
      {
        pluginId: '@acme/dsh-alpha',
        entryId: 'alpha',
        registerCount: 3,
        labels: ['alpha: register alpha_tool'],
        corpus: "function run(){ return ['source_tool', 'shared_tool'].join() }",
      },
      {
        pluginId: '@acme/dsh-beta',
        entryId: 'beta',
        registerCount: 1,
        labels: [],
        corpus:
          "function run(){ return ['shared_tool', 'Unique gamma description text for matching'].join() }",
      },
      {
        pluginId: '@me/dsh-token-vault',
        entryId: 'vault',
        registerCount: 7,
        labels: [],
        corpus: '',
      },
      {
        pluginId: '@a/web-kit',
        entryId: 'web-kit',
        registerCount: 1,
        labels: [],
        corpus: "const tool = 'web_lookup'",
      },
      {
        pluginId: '@b/other',
        entryId: 'other',
        registerCount: 1,
        labels: [],
        corpus: "const web_lookup = 'web_lookup'",
      },
    ]
    const owners = attributeToolOwners(
      [
        { name: 'alpha_tool' },
        { name: 'source_tool' },
        { name: 'shared_tool' },
        { name: 'gamma_tool', description: 'Unique gamma description text for matching and more' },
        { name: 'vault_set' },
        { name: 'web_lookup' },
        { name: 'catalog_tool', nameInCatalog: true },
        { name: 'explicit_tool', explicitPluginId: 'host-explicit' },
      ],
      candidates,
    )
    expect(owners.get('alpha_tool')).toBe('@acme/dsh-alpha')
    expect(owners.get('source_tool')).toBe('@acme/dsh-alpha')
    // 多个候选源码都含 shared_tool，前缀得分相同 → 不猜测。
    expect(owners.has('shared_tool')).toBe(false)
    expect(owners.get('gamma_tool')).toBe('@acme/dsh-beta')
    expect(owners.get('vault_set')).toBe('@me/dsh-token-vault')
    // 两个候选都含源码，但 @a/web-kit 的包 token 与 web_lookup 前缀吻合 → 高分胜出。
    expect(owners.get('web_lookup')).toBe('@a/web-kit')
    expect(owners.has('catalog_tool')).toBe(false)
    expect(owners.has('explicit_tool')).toBe(false)
  })

  it('uses unique residual registration slots only when one active candidate matches', () => {
    const candidates = [
      {
        pluginId: 'dsh-free-search',
        entryId: 'fs',
        registerCount: 3,
        labels: ['free-search: register one_tool'],
        corpus: '',
      },
      {
        pluginId: 'dsh-official',
        entryId: 'official',
        registerCount: 20,
        labels: [],
        corpus: '',
      },
    ]
    const owners = attributeToolOwners(
      [{ name: 'one_tool' }, { name: 'two_tool' }, { name: 'three_tool' }],
      candidates,
    )
    expect(owners.get('one_tool')).toBe('dsh-free-search')
    expect(owners.get('two_tool')).toBe('dsh-free-search')
    expect(owners.get('three_tool')).toBe('dsh-free-search')

    const ambiguous = attributeToolOwners(
      [{ name: 'one_tool' }, { name: 'two_tool' }, { name: 'three_tool' }],
      [
        candidates[0]!,
        {
          ...candidates[0]!,
          pluginId: 'dsh-other',
          entryId: 'other2',
          labels: ['other: one_tool'],
        },
      ],
    )
    expect(ambiguous.has('two_tool')).toBe(false)
  })

  it('fails soft when optional host services are missing, throwing, or partially broken', () => {
    const throwingHost = {
      get() {
        throw new Error('optional service missing')
      },
      loader: { entries: () => [] },
      registry: null,
    }
    const sources = resolveHostOwnershipSources(throwingHost)
    expect(sources.loader?.entries?.()).toEqual([])
    expect(sources.registry).toBeNull()
    expect(resolveHostToolOwners([{ name: 'x' }], null).size).toBe(0)
    expect(
      resolveHostToolOwners([{ name: 'x' }], {
        loader: {
          entries() {
            throw new Error('boom')
          },
        },
        registry: {
          values() {
            throw new Error('boom')
          },
        },
      }).size,
    ).toBe(0)
  })

  it('integrates into collectHostToolDefs without overriding explicit owners and uses catalog hints for official plugins', async () => {
    const entry: HostLoaderEntryLike = {
      options: { id: 'ext', name: '@acme/dsh-ext' },
      fiber: {
        uid: 1,
        runtime: {
          callback: function extCallback() {
            return 'third_tool explicit_tool web_fetch'
          },
        },
        getEffects: () => [{ label: 'tools.register()' }, { label: 'ext: register third_tool' }],
      },
      moduleNamespace: {},
    }
    const tools = {
      getAll: () => [
        { name: 'third_tool', description: 'third party tool', parameters: {} },
        {
          name: 'explicit_tool',
          description: 'explicit',
          parameters: {},
          pluginId: 'host-explicit',
        },
        { name: 'web_fetch', description: 'official', parameters: {} },
        { name: 'cua_run_code', description: 'official cua', parameters: {} },
      ],
    }
    const out = await collectHostToolDefs({
      tools,
      ownership: {
        loader: { entries: () => [entry] },
        registry: { values: () => [] },
      },
    })
    const byName = new Map(out.defs.map((d) => [d.name, d]))
    expect(byName.get('third_tool')?.pluginId).toBe('@acme/dsh-ext')
    expect(byName.get('explicit_tool')?.pluginId).toBe('host-explicit')
    // v1.19：不再内置官方工具静态表；无宿主目录时仅按运行时候选源码证据归属。
    expect(byName.get('web_fetch')?.pluginId).toBe('@acme/dsh-ext')
    expect(byName.get('cua_run_code')?.pluginId).toBeNull()

    const withCatalog = await collectHostToolDefs({
      tools,
      ownership: {
        loader: { entries: () => [entry] },
        registry: { values: () => [] },
      },
      catalog: [
        { pluginId: 'dsh-tool-web', enabled: true, phase: 'active' },
        { pluginId: 'dsh-cua', enabled: true, phase: 'active' },
      ],
    })
    const catalogOwners = new Map(withCatalog.defs.map((d) => [d.name, d.pluginId]))
    expect(catalogOwners.get('web_fetch')).toBe('dsh-tool-web')
    expect(catalogOwners.get('cua_run_code')).toBe('dsh-cua')
    expect(catalogOwners.get('third_tool')).toBe('@acme/dsh-ext')
    expect(catalogOwners.get('explicit_tool')).toBe('host-explicit')
  })
})

describe('panel flicker regression invariants (v1.18)', () => {
  const read = (rel: string): string => readFileSync(resolve(process.cwd(), rel), 'utf8')

  it('keeps background polling silent and uses low-frequency page sync', () => {
    const app = read('src/client/app.ts')
    expect(app).toContain('const PAGE_SYNC_MS = 15_000')
    expect(app).toContain('statusSigRef')
    // setRefreshing(true) 只允许出现在手动刷新处理函数中一次。
    expect(app.match(/setRefreshing\(true\)/g) ?? []).toHaveLength(1)
    expect(app).toContain('manualRefresh')
    for (const page of ['Config', 'Pool', 'Audit', 'Overview', 'Workspaces', 'Session']) {
      expect(read(`src/client/pages/${page}.ts`)).toMatch(
        new RegExp(`export const ${page}Page = memo\\(${page}PageImpl\\)`),
      )
    }
  })

  it('ships an informative GitHub card with version and external-link affordance', () => {
    const app = read('src/client/app.ts')
    const ui = read('src/client/panel-css.ts') + read('src/client/icons.ts')
    const dict =
      read('src/client/i18n/dict.ts') +
      read('src/client/i18n/messages.zh.ts') +
      read('src/client/i18n/messages.en.ts')
    expect(app).toContain("'data-github-version': ghVersion")
    expect(app).toContain('ExternalLinkIcon')
    expect(ui).toContain('tg-github-card__version')
    expect(ui).toContain('export function ExternalLinkIcon')
    expect(dict).toContain("'gateway.github.label': 'dsh-plugin-anicgate'")
    expect(dict).toContain("'gateway.github.repo': 'GitHub · xuanyuanchumo'")
    expect(dict).toContain("'gateway.github.ariaVersion'")
  })
})
