import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  collectHostPluginCatalog,
  emptyHostPluginCatalog,
  readLocalizedPluginText,
  resolveHostCatalogSources,
  sanitizeHostPluginCatalog,
  sanitizePluginIcon,
} from '../src/host/plugin-catalog.js'
import {
  attributeToolOwners,
  hasRegistrationStyleMatch,
  hasToolDefinitionLiteral,
  hasToolLabelEvidence,
  mergeCatalogOwnerCandidates,
  normalizePluginId,
  resolveHostToolOwners,
  stripComments,
  type HostLoaderEntryLike,
  type PluginOwnerCandidate,
} from '../src/host/plugin-owners.js'
import {
  collectHostToolDefs,
  inferToolPluginId,
  parseHostToolDefs,
} from '../src/host/tool-scopes.js'
import { GatewayCore } from '../src/gateway/core.js'
import type { HostCapabilities } from '../src/host/adapter.js'
import { buildPoolGroups, filterPoolEntries, UNOWNED_GROUP_KEY } from '../src/client/pool-groups.js'
import type { PoolEntry, PoolPluginInfo } from '../src/client/types.js'

const VALID_ICON = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='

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

describe('dynamic tool ownership without static tables (v1.19)', () => {
  it('strips JS comments while preserving string and template literals', () => {
    const source = [
      "const url = 'http://example.com/read_image'",
      '// read_image in a line comment',
      'const tpl = `/* applyReadImageTool */ keep`',
      '/* block registerWaitAgent() */',
      'const s = "a\\"b // still string"',
      'const re = /not-a-comment/',
    ].join('\n')
    const out = stripComments(source)
    expect(out).toContain("'http://example.com/read_image'")
    expect(out).not.toContain('in a line comment')
    expect(out).toContain('`/* applyReadImageTool */ keep`')
    expect(out).not.toContain('block registerWaitAgent')
    expect(out).toContain('"a\\"b // still string"')
    expect(out).toContain('/not-a-comment/')
    expect(stripComments('')).toBe('')
  })

  it('recognizes registration-style helper identifiers with identifier boundaries', () => {
    expect(hasRegistrationStyleMatch('function applyReadTool() {}', 'read')).toBe(true)
    expect(hasRegistrationStyleMatch('function applyReadImageTool() {}', 'read_image')).toBe(true)
    expect(hasRegistrationStyleMatch('const registerWaitAgent = 1', 'wait_agent')).toBe(true)
    expect(hasRegistrationStyleMatch('applyApplyPatchTool(ctx)', 'apply_patch')).toBe(true)
    expect(hasRegistrationStyleMatch('function applyReader() {}', 'read')).toBe(false)
    expect(hasRegistrationStyleMatch('function preapplyReadTool() {}', 'read')).toBe(false)
    expect(hasRegistrationStyleMatch('', 'read')).toBe(false)
    expect(hasRegistrationStyleMatch('applyTool()', '')).toBe(false)
    // 真实宿主回归：register 可直连，泛动词必须带工具语义后缀
    expect(hasRegistrationStyleMatch('function registerListAgents(ctx) {}', 'list_agents')).toBe(
      true,
    )
    expect(
      hasRegistrationStyleMatch(
        'function registerListSubagentModels(ctx) {}',
        'list_subagent_models',
      ),
    ).toBe(true)
    expect(hasRegistrationStyleMatch('function createRunCodeTransport() {}', 'run_code')).toBe(true)
    expect(hasRegistrationStyleMatch('function createSkill() {}', 'skill')).toBe(false)
    expect(hasRegistrationStyleMatch('function makeReadImage() {}', 'read_image')).toBe(false)
    expect(hasRegistrationStyleMatch('function createWriteStream() {}', 'write')).toBe(false)
    expect(hasRegistrationStyleMatch('function createReadStream() {}', 'read')).toBe(false)
  })

  it('filters noisy effect labels and requires exact closing quotes for definition literals', () => {
    expect(hasToolLabelEvidence('tool-agent-team.team_task_create', 'team_task_create')).toBe(true)
    expect(hasToolLabelEvidence('ext: register third_tool', 'third_tool')).toBe(true)
    expect(hasToolLabelEvidence('create_skill', 'create_skill')).toBe(true)
    expect(hasToolLabelEvidence('dsh-better-sidebar: clue agent read route', 'read')).toBe(false)
    expect(hasToolLabelEvidence('ctx.on("fs/edit-intent")', 'edit')).toBe(false)
    expect(hasToolLabelEvidence('skill-filesystem watcher', 'skill')).toBe(false)
    expect(hasToolLabelEvidence('tool-pwsh-persistent', 'pwsh')).toBe(false)
    expect(hasToolLabelEvidence('ctx.on("subagent:identity")', 'subagent')).toBe(false)

    expect(hasToolDefinitionLiteral("defineTool({ name: 'get_goal' })", 'get_goal')).toBe(true)
    expect(hasToolDefinitionLiteral('const TOOL_NAME = "web_gui_login"', 'web_gui_login')).toBe(
      true,
    )
    expect(hasToolDefinitionLiteral('name: "subagent:identity"', 'subagent')).toBe(false)
    expect(hasToolDefinitionLiteral("name: 'read_only'", 'read')).toBe(false)
    expect(hasToolDefinitionLiteral('const name = "subagent"', 'subagent')).toBe(false)
    expect(
      hasToolDefinitionLiteral(
        "ctx.tools.register(loginTool(ctx)); description: 'call `web_gui_login` after restart'",
        'web_gui_login',
      ),
    ).toBe(false)
  })

  it('resolves real-host misattribution patterns without static plugin mappings', () => {
    const mk = (
      pluginId: string,
      registerCount: number,
      corpus: string,
      labels: string[] = [],
    ): PluginOwnerCandidate => ({ pluginId, entryId: pluginId, registerCount, labels, corpus })
    const candidates: PluginOwnerCandidate[] = [
      mk('dsh-skill', 0, "ctx.tools.register(buildSkillTool('skill'))"),
      mk('dsh-tool-skill', 3, "defineTool({ name: 'skill' })"),
      mk('dsh-session-projection-cache', 0, 'const cache = sessionProjectionCache'),
      mk('dsh-storage-domain', 0, 'const domain = storageDomain'),
      mk(
        'dsh-free-search',
        11,
        "defineTool({ name: 'cache_search' }); defineTool({ name: 'domain_search' })",
      ),
      mk('dsh-tool-schedule', 18, 'const name = `schedule_${op}`'),
      mk('dsh-schedule', 0, 'ctx.sessionProjections.register(scheduleProjection)'),
      mk('dsh-api-job-controller', 0, 'const controller = jobsController'),
      mk('dsh-tool-jobs', 9, "defineTool({ name: 'job_output' })"),
      mk('dsh-tool-web', 0, "fetchPage({ mode: 'web_fetch' })"),
      mk('dsh-tool-call-timeout-policy', 4, "description: 'policy for mcp tools'"),
      mk('dsh-tool-fs-search', 12, "description: 'search tools'"),
      mk('dsh-tools', 0, 'export const RUN_CODE_NAME = "run_code"'),
      mk('dsh-tool-registry-ptc', 0, 'new PtcToolRegistry(createRunCodeTransport(ctx))'),
      mk('dsh-api-workspace-files', 0, "defineTool({ name: 'read' })"),
      mk('dsh-goal', 0, "defineTool({ name: 'edit' })"),
      mk('dsh-tool-subagent-control', 9, "name: 'subagent:identity'; registerWaitAgent(ctx)"),
      mk('dsh-tool-subagent', 15, 'const name = config.toolName ?? "subagent"'),
      mk(
        '@michengai/dsh-skills-manager',
        1,
        "const toolName = 'create_skill'; defineTool({ name: toolName })",
      ),
      mk('dsh-providers-hub', 1, 'function makeReadImage() {}'),
      mk(
        '@lynn123411/dsh-web-auth-url',
        1,
        'description: "call `web_gui_login`"; ctx.tools.register(loginTool(ctx))',
      ),
      mk(
        'dsh-tool-fs',
        28,
        'function apply(){ applyReadTool(ctx); applyEditTool(ctx); applyReadImageTool(ctx) }',
      ),
      mk('dsh-subagent', 0, 'class SubagentManager {}'),
    ]
    const owners = attributeToolOwners(
      [
        { name: 'skill' },
        { name: 'cache_search' },
        { name: 'domain_search' },
        { name: 'schedule_create' },
        { name: 'job_output' },
        { name: 'web_gui_login' },
        { name: 'run_code' },
        { name: 'mcp_connector_connect' },
        { name: 'mcp_connector_policy' },
        { name: 'read' },
        { name: 'edit' },
        { name: 'subagent' },
        { name: 'wait_agent' },
        { name: 'create_skill' },
        { name: 'read_image' },
      ],
      candidates,
    )
    expect(owners.get('skill')).toBe('dsh-tool-skill')
    expect(owners.get('cache_search')).toBe('dsh-free-search')
    expect(owners.get('domain_search')).toBe('dsh-free-search')
    expect(owners.get('schedule_create')).toBe('dsh-tool-schedule')
    expect(owners.get('job_output')).toBe('dsh-tool-jobs')
    expect(owners.get('web_gui_login')).toBe('@lynn123411/dsh-web-auth-url')
    expect(owners.get('run_code')).toBe('dsh-tool-registry-ptc')
    expect(owners.get('read')).toBe('dsh-tool-fs')
    expect(owners.get('edit')).toBe('dsh-tool-fs')
    expect(owners.get('subagent')).toBe('dsh-tool-subagent')
    expect(owners.get('wait_agent')).toBe('dsh-tool-subagent-control')
    expect(owners.get('create_skill')).toBe('@michengai/dsh-skills-manager')
    expect(owners.get('read_image')).toBe('dsh-tool-fs')
    // 没有 mcp-connector 候选时，不能被 tool 包名的弱重叠（policy/search）猜测归属。
    expect(owners.has('mcp_connector_policy')).toBe(false)
    expect(owners.has('mcp_connector_connect')).toBe(false)

    // 同类真实宿主样本补齐 mcp-connector 后由包名前缀高分唯一归属。
    const withConnector = attributeToolOwners(
      [{ name: 'mcp_connector_connect' }, { name: 'mcp_connector_policy' }],
      [...candidates, mk('dsh-mcp-connector', 25, 'registerTools(ctx)')],
    )
    expect(withConnector.get('mcp_connector_connect')).toBe('dsh-mcp-connector')
    expect(withConnector.get('mcp_connector_policy')).toBe('dsh-mcp-connector')
  })

  it('does not attribute from stripped comments and prefers real registrations', () => {
    const providers: PluginOwnerCandidate = {
      pluginId: 'dsh-providers-hub',
      entryId: 'providers',
      registerCount: 1,
      labels: [],
      corpus: stripComments(
        "// 与官方 read_image 的兼容\nfunction analyzeImage(){ return 'analyze_image' }",
      ),
    }
    const fs: PluginOwnerCandidate = {
      pluginId: 'dsh-tool-fs',
      entryId: 'fs',
      registerCount: 1,
      labels: [],
      corpus: stripComments(
        'function apply(){ applyReadTool(ctx); applyWriteTool(ctx); applyApplyPatchTool(ctx); applyReadImageTool(ctx) }',
      ),
    }
    const owners = attributeToolOwners(
      [
        { name: 'read_image' },
        { name: 'write' },
        { name: 'apply_patch' },
        { name: 'analyze_image' },
      ],
      [providers, fs],
    )
    expect(owners.get('read_image')).toBe('dsh-tool-fs')
    expect(owners.get('write')).toBe('dsh-tool-fs')
    expect(owners.get('apply_patch')).toBe('dsh-tool-fs')
    expect(owners.get('analyze_image')).toBe('dsh-providers-hub')

    // 只有注释提到 read_image 的候选不能单独造成归属。
    const alone = attributeToolOwners([{ name: 'read_image' }], [providers])
    expect(alone.has('read_image')).toBe(false)
  })

  it('weights exact package tokens over sibling packages and resolves catalog-only prefix hints', () => {
    const subagent: PluginOwnerCandidate = {
      pluginId: 'dsh-tool-subagent',
      entryId: 'sub',
      registerCount: 1,
      labels: [],
      corpus: "const toolName = config.toolName ?? 'subagent'; register(toolName)",
    }
    const control: PluginOwnerCandidate = {
      pluginId: 'dsh-tool-subagent-control',
      entryId: 'sub-ctl',
      registerCount: 1,
      labels: [],
      corpus: "const name = 'subagent'; listAgents(ctx); registerWaitAgent(ctx)",
    }
    const owners = attributeToolOwners(
      [{ name: 'subagent' }, { name: 'subagent_fork' }, { name: 'wait_agent' }],
      [subagent, control],
    )
    expect(owners.get('subagent')).toBe('dsh-tool-subagent')
    expect(owners.get('subagent_fork')).toBe('dsh-tool-subagent')
    expect(owners.get('wait_agent')).toBe('dsh-tool-subagent-control')

    const hints = [
      { pluginId: 'dsh-tool-web', enabled: true, phase: 'active' as const },
      { pluginId: 'dsh-tool-schedule', enabled: true, phase: 'active' as const },
      { pluginId: 'dsh-disabled-tool', enabled: false, phase: null },
      { pluginId: 'dsh-failed-tool', enabled: true, phase: 'failed' as const },
      { pluginId: 'dsh-enabled-no-phase', enabled: true, phase: null },
    ]
    const merged = mergeCatalogOwnerCandidates([], hints)
    expect(merged.map((c) => c.pluginId)).toEqual([
      'dsh-tool-web',
      'dsh-tool-schedule',
      'dsh-enabled-no-phase',
    ])
    expect(merged.every((c) => c.catalogOnly === true)).toBe(true)
    // 运行时候选优先于同名 catalog 提示。
    const runtime: PluginOwnerCandidate = {
      pluginId: 'dsh-tool-web',
      entryId: 'web-runtime',
      registerCount: 2,
      labels: [],
      corpus: '',
    }
    expect(mergeCatalogOwnerCandidates([runtime], hints)[0]).toBe(runtime)

    const resolved = resolveHostToolOwners(
      [
        { name: 'web_fetch' },
        { name: 'schedule_daily' },
        { name: 'disabled_tool' },
        { name: 'explicit_tool', explicitPluginId: 'host-explicit' },
      ],
      null,
      hints,
    )
    expect(resolved.get('web_fetch')).toBe('dsh-tool-web')
    expect(resolved.get('schedule_daily')).toBe('dsh-tool-schedule')
    expect(resolved.has('disabled_tool')).toBe(false)
    expect(resolved.has('explicit_tool')).toBe(false)

    // 两个包名判别 token 完全相同的候选冲突时保持未归属，不猜测。
    const ambiguous = attributeToolOwners(
      [{ name: 'web_fetch' }],
      [
        { ...runtime, pluginId: '@a/dsh-web', corpus: '' },
        { ...runtime, pluginId: '@b/dsh-web', entryId: 'b', corpus: '' },
      ],
    )
    expect(ambiguous.has('web_fetch')).toBe(false)
  })

  it('collects dynamic ownership with catalog hints only and leaves unknown tools unattributed', async () => {
    expect(inferToolPluginId({ name: 'web_fetch', parameters: {} })).toBeNull()
    expect(parseHostToolDefs([{ name: 'web_fetch', parameters: {} }])[0]?.pluginId).toBeNull()

    const defs = await collectHostToolDefs({
      tools: {
        getAll: () => [
          { name: 'web_fetch', parameters: {}, description: 'fetch a URL' },
          { name: 'mystery_tool', parameters: {}, description: 'no evidence anywhere' },
        ],
      },
      catalog: [
        { pluginId: 'dsh-tool-web', enabled: true, phase: 'active' },
        { pluginId: 'dsh-disabled-tool', enabled: false, phase: null },
      ],
    })
    const byName = new Map(defs.defs.map((d) => [d.name, d]))
    expect(byName.get('web_fetch')?.pluginId).toBe('dsh-tool-web')
    expect(byName.get('mystery_tool')?.pluginId).toBeNull()
    expect(normalizePluginId('dsh-tool-web')).toBe('dsh-tool-web')
  })
})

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
