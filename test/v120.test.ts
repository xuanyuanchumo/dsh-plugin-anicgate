import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_CONFIG, normalizeConfig } from '../src/config.js'
import {
  deriveDescriptionKeywords,
  deriveUnmanagedTags,
  inferUnmanagedRisky,
  isManualOnly,
  pickAutoBase,
} from '../src/pool/derive.js'
import { PoolRegistry, type HostToolDef } from '../src/pool/pool.js'
import { GatewayCore, agentKeyOf, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'
import { TOOL_NAME_RE, toolNameTokens } from '../src/shared/tool-name.js'
import { renderJsonBounded } from '../src/shared/tool-render.js'

const CAPS: HostCapabilities = {
  restrict: true,
  guard: true,
  preExecute: true,
  toolsChange: true,
  preStep: false,
  getAll: true,
  schemas: false,
  rootRead: false,
  deferLoading: false,
  tokenCounter: false,
  webServer: false,
  workingDirectory: false,
}

const DEFS: HostToolDef[] = [
  {
    name: 'gateway_tools',
    description: 'Discover and activate additional host tools on demand.',
    parameters: {},
  },
  {
    name: 'readFile',
    description: 'Read a text file from the workspace',
    parameters: {},
    deferLoading: true,
  },
  { name: 'listFiles', description: 'List files in a directory', parameters: {} },
  { name: 'webSearch', description: 'Search the web for pages about a topic', parameters: {} },
  { name: 'writeFile', description: 'Write content to a file', parameters: {} },
  { name: 'deleteFile', description: 'Delete a file permanently', parameters: {} },
  {
    name: 'analyzeImage',
    description: 'Analyze an image with a vision model',
    parameters: {},
  },
  {
    name: 'mcp_weather',
    description: 'Get the weather forecast for a city',
    parameters: {},
  },
  { name: 'managedTool', description: 'Managed read tool', parameters: {} },
]

const MANAGED_MANIFEST = {
  schemaVersion: 1 as const,
  plugin: { id: 'p-managed', version: '1.0.0' },
  tool: { name: 'managedTool' },
  tags: ['read'],
}

const tmpDirs: string[] = []

interface TestAgent extends AgentLike {
  sessionId: string
  session: { id: string; header: { cwd: string } }
  ctx: { tools: ToolsScopeFace }
  deny: string[][]
  guards: Array<(e: { name?: string; agent?: unknown }) => unknown>
}

function makeAgent(id: string): TestAgent {
  const deny: string[][] = []
  const guards: Array<(e: { name?: string; agent?: unknown }) => unknown> = []
  const tools: ToolsScopeFace = {
    restrict: (filter) => {
      deny.push([...(filter.deny ?? [])])
      return () => {}
    },
    guard: (g) => {
      guards.push(g as (e: { name?: string; agent?: unknown }) => unknown)
      return () => {}
    },
    on: () => () => {},
    getAll: () => [],
    register: () => () => {},
  }
  return {
    sessionId: id,
    session: { id, header: { cwd: 'C:\\Proj\\P' } },
    ctx: { tools },
    deny,
    guards,
  }
}

interface Setup {
  core: GatewayCore
  agent: TestAgent
  current: HostToolDef[]
  home: string
}

function setup(
  config: Record<string, unknown> = {},
  opts: { defs?: HostToolDef[]; manifest?: boolean; internal?: boolean } = {},
): Setup {
  const home = mkdtempSync(join(tmpdir(), 'tg-v120-'))
  tmpDirs.push(home)
  const current = [...(opts.defs ?? DEFS)]
  const core = new GatewayCore({
    config: {
      workspace: { enabled: false },
      admissionPolicy: 'legacy-cap',
      ...config,
    },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    capabilities: CAPS,
    toolsSource: () => current,
    now: () => 1_700_000_000_000,
  })
  core.refreshPoolFromTools()
  if (opts.manifest !== false) core.declare(MANAGED_MANIFEST as never)
  if (opts.internal !== false) core.setInternalTools(['gateway_tools'])
  return { core, agent: makeAgent('A'), current, home }
}

const msg = (text: string, stepKey: string) => ({
  stepKey,
  messages: [{ role: 'user', content: [{ type: 'text', text }] }],
})

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
})

describe('v1.20 shared tool-name, config, and derivation', () => {
  it('accepts camelCase names while keeping lowercase-first and bounded contract', () => {
    expect(TOOL_NAME_RE.test('analyzeImage')).toBe(true)
    expect(TOOL_NAME_RE.test('a')).toBe(true)
    expect(TOOL_NAME_RE.test('mcp.vault_list-2')).toBe(true)
    expect(TOOL_NAME_RE.test('Bad')).toBe(false)
    expect(TOOL_NAME_RE.test('1tool')).toBe(false)
    expect(TOOL_NAME_RE.test('has space')).toBe(false)
    expect(TOOL_NAME_RE.test('a'.repeat(65))).toBe(false)
    expect(toolNameTokens('analyzeImage')).toEqual(['analyze', 'image'])
    expect(toolNameTokens('mcp.vault_list-2')).toEqual(['mcp', 'vault', 'list'])
  })

  it('defaults to progressive disclosure and normalizes new config switches', () => {
    expect(DEFAULT_CONFIG.unmanagedPolicy).toBe('progressive')
    expect(DEFAULT_CONFIG.discoveryToolEnabled).toBe(true)
    expect(DEFAULT_CONFIG.autoBaseEnabled).toBe(true)
    const def = normalizeConfig({}).config
    expect(def.unmanagedPolicy).toBe('progressive')
    expect(def.discoveryToolEnabled).toBe(true)
    expect(def.autoBaseEnabled).toBe(true)
    const custom = normalizeConfig({
      unmanagedPolicy: 'pass-through',
      discoveryToolEnabled: false,
      autoBaseEnabled: false,
      baseTools: ['analyzeImage', 'Bad Name'],
    })
    expect(custom.config.unmanagedPolicy).toBe('pass-through')
    expect(custom.config.discoveryToolEnabled).toBe(false)
    expect(custom.config.autoBaseEnabled).toBe(false)
    // 任一非法工具名会令整个数组校验失败并回退基线（安全默认）
    expect(custom.config.baseTools).toEqual([])
    expect(custom.errors.length).toBeGreaterThan(0)
    const camel = normalizeConfig({ baseTools: ['analyzeImage', 'mcp.vault_list'] })
    expect(camel.errors).toEqual([])
    expect(camel.config.baseTools).toEqual(['analyzeImage', 'mcp.vault_list'])
    const bad = normalizeConfig({ unmanagedPolicy: 'bogus' })
    expect(bad.config.unmanagedPolicy).toBe('progressive')
    expect(bad.errors.some((e) => e.includes('unmanagedPolicy'))).toBe(true)
  })

  it('infers tags, keywords, and risk for unmanaged camelCase/snake_case tools', () => {
    const cfg = normalizeConfig({}).config
    const analyzeTags = deriveUnmanagedTags(
      'analyzeImage',
      'Analyze an image with vision',
      undefined,
      cfg,
    )
    expect(analyzeTags).toContain('media')
    const readTags = deriveUnmanagedTags('readFile', 'Read a text file', [], cfg)
    expect(readTags).toContain('read')
    expect(readTags).toContain('file')
    const writeTags = deriveUnmanagedTags('writeFile', 'Write content to a file', [], cfg)
    expect(writeTags).toContain('write')

    const riskyDelete = inferUnmanagedRisky('deleteFile', 'Delete a file', ['file'])
    expect(riskyDelete).toBe(true)
    expect(inferUnmanagedRisky('writeFile', 'Overwrite an existing file', ['write', 'file'])).toBe(
      false,
    )
    expect(inferUnmanagedRisky('dropTable', '', [])).toBe(true)
    expect(
      isManualOnly(
        { name: 'writeFile', description: '', tags: ['write'], manifestStatus: 'unmanaged' },
        cfg,
      ),
    ).toBe(false)
    expect(
      isManualOnly(
        { name: 'deleteFile', description: '', tags: ['file'], manifestStatus: 'unmanaged' },
        cfg,
      ),
    ).toBe(true)

    const kws = deriveDescriptionKeywords(
      'readFile',
      'Reads documents and returns page snippets; 读取文档内容',
    )
    expect(kws.length).toBeLessThanOrEqual(12)
    expect(kws).not.toContain('read') // 名称词元不重复作为关键词
    expect(kws).not.toContain('file')
    expect(new Set(kws).size).toBe(kws.length)
    expect(kws.every((k) => /^[a-z0-9_-]{2,24}$/.test(k) || /^[\u3400-\u9fff]{2,8}$/.test(k))).toBe(
      true,
    )
  })

  it('auto base picks only unmanaged read/file tools, excludes write/shell/destructive, max 6', () => {
    const cfg = normalizeConfig({}).config
    const pool = new PoolRegistry(cfg, { now: () => 1, onAudit: () => {} })
    const defs: HostToolDef[] = [
      ...DEFS,
      { name: 'runShell', description: 'Run a shell command', parameters: {} },
      { name: 'readMe1', description: 'Read file one', parameters: {} },
      { name: 'readMe2', description: 'Read file two', parameters: {} },
      { name: 'readMe3', description: 'Read file three', parameters: {} },
      { name: 'readMe4', description: 'Read file four', parameters: {} },
      { name: 'readMe5', description: 'Read file five', parameters: {} },
    ]
    pool.rebuild(defs)
    const snap = pool.current()
    const picked = pickAutoBase(snap.all, true, true)
    expect(picked.length).toBeLessThanOrEqual(6)
    expect(picked).toContain('readFile')
    expect(picked).not.toContain('writeFile')
    expect(picked).not.toContain('runShell')
    expect(picked).not.toContain('deleteFile')
    expect(picked).not.toContain('analyzeImage')
    expect(picked).not.toContain('managedTool')
    expect(pickAutoBase(snap.all, false, true)).toEqual([])
    expect(pickAutoBase(snap.all, true, false)).toEqual([])
    // 池记录带动态推断标签/关键词
    const rec = snap.byName.get('analyzeImage')!
    expect(rec.tags).toContain('media')
    expect(rec.keywords.length).toBeGreaterThan(0)
  })
})

describe('v1.20 progressive core behavior', () => {
  it('auto-bases read/file tools, exposes gateway_tools, and hides the rest behind restrict', async () => {
    const { core, agent } = setup()
    await core.onPreStep(agent, msg('你好', 's1'))
    const st = core.status(agentKeyOf(agent)!)
    const session = st.session!
    expect(session.activeSet).toContain('gateway_tools')
    expect(session.activeSet).toContain('readFile')
    expect(session.activeSet).toContain('listFiles')
    expect(session.activeSet).not.toContain('webSearch')
    expect(session.activeSet).not.toContain('writeFile')
    expect(session.activeSet).not.toContain('deleteFile')
    expect(session.activeSet).not.toContain('managedTool')
    const visible = new Set(session.activeSet)
    expect(visible.size).toBe(3)
    expect(session.visibleCount).toBe(3)
    expect(session.visibleTokens).toBeGreaterThan(0)
    expect(session.tokenSavedRatio).toBeGreaterThan(0)
    expect(st.gateway.unmanagedPolicy).toBe('progressive')
    expect(st.pool.baseTokenEstimate).toBeGreaterThan(0)
    expect(st.pool.estimatedTokenSaved).toBeGreaterThan(0)
    expect(st.pool.deferLoading).toBe(1)
    // restrict deny 名单覆盖被隐藏的宿主工具
    const deny = new Set(agent.deny.at(-1) ?? [])
    expect(deny.has('webSearch')).toBe(true)
    expect(deny.has('writeFile')).toBe(true)
    expect(deny.has('deleteFile')).toBe(true)
    expect(deny.has('readFile')).toBe(false)
    expect(deny.has('gateway_tools')).toBe(false)
  })

  it('unlocks matching unmanaged tools via explicit mention and feedback queue, keeps risky manual-only', async () => {
    const { core, agent } = setup()
    await core.onPreStep(agent, msg('please use webSearch to find docs', 's1'))
    let st = core.status(agentKeyOf(agent)!)
    // 显式 “use webSearch” 命中 → 自动解锁
    expect(st.session!.activeSet).toContain('webSearch')

    const guardOf = (name: string): { reason?: string; info?: { code?: string } } | undefined => {
      const v = agent.guards.at(-1)!({ name, agent })
      return v && typeof v === 'object'
        ? (v as { reason?: string; info?: { code?: string } })
        : undefined
    }
    // analyzeImage 未命中 → 隐藏调用被拒并进入反馈队列
    const denied = guardOf('analyzeImage')
    expect(denied?.reason).toContain('NOT_ACTIVE')
    await core.onPreStep(agent, msg('', 's2'))
    st = core.status(agentKeyOf(agent)!)
    expect(st.session!.activeSet).toContain('analyzeImage')
    expect(guardOf('analyzeImage')).toBeUndefined()

    // 高危 deleteFile 仅手动解锁，不能进入自动/反馈队列
    const risky = guardOf('deleteFile')
    expect(risky?.reason).toContain('MANUAL_ONLY')
    await core.onPreStep(agent, msg('deleteFile', 's3'))
    st = core.status(agentKeyOf(agent)!)
    expect(st.session!.activeSet).not.toContain('deleteFile')
    const manual = core.unlock(agentKeyOf(agent)!, 'deleteFile')
    expect(manual.ok).toBe(true)
    expect(core.status(agentKeyOf(agent)!).session!.activeSet).toContain('deleteFile')
  })

  it('discovers, lists, activates, and reports tools via gateway_tools with strict argument validation', async () => {
    const { core, agent } = setup()
    const id = agentKeyOf(agent)!
    await core.onPreStep(agent, msg('hi', 's1'))

    const search = core.handleGatewayTools(id, { action: 'search', query: 'image analysis' })
    expect(search.ok).toBe(true)
    expect(search.items?.map((i) => i.name)).toContain('analyzeImage')
    expect(search.items?.find((i) => i.name === 'analyzeImage')?.manual).toBe(false)
    expect(search.items?.some((i) => i.name === 'gateway_tools')).toBe(false)

    const weather = core.handleGatewayTools(id, { action: 'search', query: '天气' })
    expect(weather.items?.map((i) => i.name)).toContain('mcp_weather')

    const empty = core.handleGatewayTools(id, { action: 'search', query: 'zzzz-nope-999' })
    expect(empty.ok).toBe(true)
    expect(empty.items).toEqual([])
    expect(empty.total).toBe(0)

    const listLimited = core.handleGatewayTools(id, { action: 'list', limit: 2 })
    expect(listLimited.items?.length).toBe(2)
    expect(listLimited.total).toBe(8) // 9 defs - 1 internal gateway_tools
    expect(listLimited.truncated).toBe(true)

    const status = core.handleGatewayTools(id, { action: 'status' })
    expect(status.ok).toBe(true)
    expect(status.total).toBe(8)
    expect(status.visibleCount).toBe(3)
    expect(status.activeCount).toBe(3)

    // 显式搜索高危工具仍返回但标记 manual，激活被拒
    const risky = core.handleGatewayTools(id, { action: 'search', query: 'delete file' })
    const riskyItem = risky.items?.find((i) => i.name === 'deleteFile')
    expect(riskyItem?.manual).toBe(true)
    const actRisky = core.handleGatewayTools(id, { action: 'activate', tools: ['deleteFile'] })
    expect(actRisky.results?.[0]).toEqual({ name: 'deleteFile', ok: false, code: 'MANUAL_ONLY' })

    // 大小写不敏感唯一匹配激活；重复调用返回 ALREADY_ACTIVE
    const act = core.handleGatewayTools(id, {
      action: 'activate',
      tools: ['analyzeimage', 'missingTool'],
    })
    expect(act.ok).toBe(true)
    expect(act.results).toEqual([
      { name: 'analyzeImage', ok: true, code: 'ACTIVATED' },
      { name: 'missingTool', ok: false, code: 'NOT_REGISTERED' },
    ])
    const act2 = core.handleGatewayTools(id, { action: 'activate', tools: ['analyzeImage'] })
    expect(act2.results?.[0]).toEqual({ name: 'analyzeImage', ok: true, code: 'ALREADY_ACTIVE' })

    // 下一步可见集包含激活工具
    await core.onPreStep(agent, msg('', 's2'))
    expect(core.status(id).session!.activeSet).toContain('analyzeImage')
    const auditKinds = core.auditLog.list(100).map((e) => e.kind)
    expect(auditKinds).toContain('discovery_activate')

    // 严格参数校验
    expect(core.handleGatewayTools(id, null).error?.code).toBe('INVALID_ARGS')
    expect(core.handleGatewayTools(id, []).error?.code).toBe('INVALID_ARGS')
    expect(core.handleGatewayTools(id, { action: 'search' }).error?.code).toBe('INVALID_ARGS')
    expect(
      core.handleGatewayTools(id, { action: 'search', query: 'x', extra: 1 }).error?.code,
    ).toBe('INVALID_ARGS')
    expect(
      core.handleGatewayTools(id, { action: 'search', query: 'x', tools: ['a'] }).error?.code,
    ).toBe('INVALID_ARGS')
    expect(
      core.handleGatewayTools(id, { action: 'search', query: 'x', limit: 0 }).error?.code,
    ).toBe('INVALID_ARGS')
    expect(core.handleGatewayTools(id, { action: 'search', query: 'x', limit: 2.5 }).ok).toBe(true)
    expect(core.handleGatewayTools(id, { action: 'list', query: 'x' }).error?.code).toBe(
      'INVALID_ARGS',
    )
    expect(core.handleGatewayTools(id, { action: 'status', limit: 1 }).error?.code).toBe(
      'INVALID_ARGS',
    )
    expect(core.handleGatewayTools(id, { action: 'activate', tools: [] }).error?.code).toBe(
      'INVALID_ARGS',
    )
    expect(core.handleGatewayTools(id, { action: 'activate', tools: ['Bad'] }).error?.code).toBe(
      'INVALID_ARGS',
    )
    expect(
      core.handleGatewayTools(id, { action: 'activate', tools: Array(2001).fill('readFile') }).error
        ?.code,
    ).toBe('INVALID_ARGS')
    expect(
      core.handleGatewayTools(undefined, { action: 'activate', tools: ['webSearch'] }).error?.code,
    ).toBe('SESSION_UNAVAILABLE')
    expect(core.handleGatewayTools(undefined, { action: 'status' }).ok).toBe(true)
  })

  it('filters denied and out-of-scope tools from discovery and blocks activation', async () => {
    const { core, agent } = setup()
    const id = agentKeyOf(agent)!
    await core.onPreStep(agent, msg('', 's1'))
    expect(core.deny(id, 'webSearch').ok).toBe(true)
    const search = core.handleGatewayTools(id, { action: 'search', query: 'search web' })
    expect(search.items?.some((i) => i.name === 'webSearch')).toBe(false)
    const act = core.handleGatewayTools(id, { action: 'activate', tools: ['webSearch'] })
    expect(act.results?.[0]).toEqual({ name: 'webSearch', ok: false, code: 'USER_DENIED' })
    const list = core.handleGatewayTools(id, { action: 'list', limit: 50 })
    expect(list.items?.some((i) => i.name === 'webSearch')).toBe(false)
  })

  it('enforces maxActiveTools and token budget when activating via gateway_tools', async () => {
    const maxActive = setup({ maxActiveTools: 3 })
    await maxActive.core.onPreStep(maxActive.agent, msg('', 's1'))
    const res = maxActive.core.handleGatewayTools(maxActive.agent.sessionId, {
      action: 'activate',
      tools: ['webSearch'],
    })
    expect(res.results?.[0]).toEqual({
      name: 'webSearch',
      ok: false,
      code: 'BLOCKED_BY_MAX_ACTIVE',
    })

    const longDefs = DEFS.map((d) =>
      d.name === 'managedTool' ? { ...d, description: 'x'.repeat(3000) } : d,
    )
    const tokenCapped = setup(
      { baseTools: ['managedTool'], maxActiveTokens: 500 },
      { defs: longDefs },
    )
    await tokenCapped.core.onPreStep(tokenCapped.agent, msg('', 's1'))
    const res2 = tokenCapped.core.handleGatewayTools(tokenCapped.agent.sessionId, {
      action: 'activate',
      tools: ['webSearch'],
    })
    expect(res2.results?.[0]).toEqual({
      name: 'webSearch',
      ok: false,
      code: 'BLOCKED_BY_TOKEN_BUDGET',
    })
  })

  it('reapplies restrict immediately when host tool universe changes (no leak window)', async () => {
    const { core, agent, current } = setup()
    await core.onPreStep(agent, msg('', 's1'))
    expect((agent.deny.at(-1) ?? []).includes('newTool')).toBe(false)
    const before = core.metrics.snapshot()['restrict_reapplied_total'] ?? 0

    current.push({ name: 'newTool', description: 'Brand new host tool', parameters: {} })
    core.applyToolDefs(current)
    core.onHostToolsChanged()
    expect((agent.deny.at(-1) ?? []).includes('newTool')).toBe(true)
    expect(core.metrics.snapshot()['restrict_reapplied_total'] ?? 0).toBe(before + 1)
    // 新工具在下一步前也不可直接调用
    const verdict = agent.guards.at(-1)!({ name: 'newTool', agent }) as { reason?: string }
    expect(verdict?.reason).toContain('NOT_ACTIVE')
    // 全集指纹未变时重复调用不重施（防 tools/change 回环）
    core.onHostToolsChanged()
    expect(core.metrics.snapshot()['restrict_reapplied_total'] ?? 0).toBe(before + 1)
  })

  it('honors hot config switch progressive → deny and keeps internal entry exempt', async () => {
    const { core, agent } = setup()
    await core.onPreStep(agent, msg('use webSearch', 's1'))
    expect(core.status(agent.sessionId).session!.activeSet).toContain('webSearch')

    core.patchConfig({ unmanagedPolicy: 'deny' })
    await core.onPreStep(agent, msg('', 's2'))
    const active = new Set(core.status(agent.sessionId).session!.activeSet)
    expect(active.has('webSearch')).toBe(false)
    expect(active.has('readFile')).toBe(false)
    expect(active.has('listFiles')).toBe(false)
    expect(active.has('gateway_tools')).toBe(true)
    const deny = new Set(agent.deny.at(-1) ?? [])
    expect(deny.has('webSearch')).toBe(true)
    expect(deny.has('gateway_tools')).toBe(false)
    // deny 策略下 gateway_tools 激活未纳管工具返回 UNMANAGED
    const res = core.handleGatewayTools(agent.sessionId, {
      action: 'activate',
      tools: ['analyzeImage'],
    })
    expect(res.results?.[0]?.code).toBe('UNMANAGED')
  })

  it('fail-closes overflow tools in progressive mode (hidden, restricted, not discoverable)', async () => {
    const { core, agent } = setup({ maxPoolTools: 4 })
    await core.onPreStep(agent, msg('', 's1'))
    const snap = core.pool.current()
    expect(snap.overflow).toBeGreaterThan(0)
    const overflowName = snap.overflowNames[0]!
    const deny = new Set(agent.deny.at(-1) ?? [])
    expect(deny.has(overflowName)).toBe(true)
    const search = core.handleGatewayTools(agent.sessionId, {
      action: 'search',
      query: overflowName,
    })
    expect(search.items?.some((i) => i.name === overflowName)).toBe(false)
    const verdict = agent.guards.at(-1)!({ name: overflowName, agent }) as { reason?: string }
    expect(verdict?.reason).toContain('NOT_REGISTERED')
  })

  it('returns a structured error when disabled, and never exposes a broken tool render', async () => {
    const { core, agent } = setup()
    await core.onPreStep(agent, msg('', 's1'))
    core.patchConfig({ enabled: false })
    const res = core.handleGatewayTools(agent.sessionId, { action: 'status' })
    expect(res.ok).toBe(false)
    expect(res.error?.code).toBe('GATEWAY_DISABLED')
  })
})

describe('v1.20 bounded tool output rendering', () => {
  it('keeps JSON valid under 4000 chars by trimming items and marking truncation', () => {
    const small = { ok: true, items: [{ name: 'a' }] }
    expect(JSON.parse(renderJsonBounded(small))).toEqual(small)
    const big = {
      ok: true,
      action: 'list',
      total: 60,
      items: Array.from({ length: 60 }, (_, i) => ({
        name: `tool${i}`,
        description: 'd'.repeat(180),
      })),
    }
    const rendered = renderJsonBounded(big, 4000)
    expect(rendered.length).toBeLessThanOrEqual(4000)
    const parsed = JSON.parse(rendered) as {
      ok: boolean
      items: unknown[]
      truncated: boolean
      rendered: number
      total: number
    }
    expect(parsed.ok).toBe(true)
    expect(parsed.truncated).toBe(true)
    expect(parsed.total).toBe(60)
    expect(parsed.items.length).toBe(parsed.rendered)
    expect(parsed.items.length).toBeLessThan(60)
    const fallback = renderJsonBounded({ ok: true, huge: 'x'.repeat(5000) }, 4000)
    expect(fallback.length).toBeLessThanOrEqual(4000)
    expect((JSON.parse(fallback) as { truncated: boolean }).truncated).toBe(true)
  })
})
