import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_CONFIG, normalizeConfig } from '../src/config.js'
import { PoolRegistry, type HostToolDef } from '../src/pool/pool.js'
import { resolveBase } from '../src/policy/base.js'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'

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

const def = (
  name: string,
  extra: Partial<HostToolDef> & { tags?: string[] } = {},
): HostToolDef => ({
  name,
  description: `Tool ${name}`,
  parameters: {},
  ...extra,
})

/** 模拟 standard/cordis 预设的官方工具集（12 个代表工具，含 pwsh/write/edit/job_kill/subagent）。 */
const PRESET_CORE_DEFS: HostToolDef[] = [
  def('readFile', { official: true, pluginId: 'official-fs', tags: ['read', 'file'] }),
  def('readImage', { official: true, pluginId: 'official-fs', tags: ['read', 'media'] }),
  def('write', { official: true, pluginId: 'official-fs', tags: ['write', 'file'] }),
  def('edit', { official: true, pluginId: 'official-fs', tags: ['write', 'file'] }),
  def('apply_patch', { official: true, pluginId: 'official-patch', tags: ['write', 'file'] }),
  def('glob', { official: true, pluginId: 'official-search', tags: ['search', 'glob'] }),
  def('grep', { official: true, pluginId: 'official-search', tags: ['search', 'grep'] }),
  def('pwsh', { official: true, pluginId: 'official-shell', tags: ['shell', 'exec'] }),
  def('job_list', { official: true, pluginId: 'official-jobs', tags: ['job'] }),
  def('job_kill', { official: true, pluginId: 'official-jobs', tags: ['destructive', 'job'] }),
  def('subagent', { official: true, pluginId: 'official-subagent', tags: ['agent', 'task'] }),
  def('workflow', { official: true, pluginId: 'official-workflow', tags: ['agent', 'task'] }),
]
const PRESET_CORE_NAMES = PRESET_CORE_DEFS.map((d) => d.name)

/** 根作用域工具（网关内部入口 + 第三方社区插件 + 官方团队根工具）。 */
const ROOT_DEFS: HostToolDef[] = [
  def('gateway_tools', { tags: ['tool', 'discovery'] }),
  def('dsh_kb_search', { pluginId: 'dsh-plugin-dev-kb', tags: ['knowledge', 'search'] }),
  def('cua_run_code', { pluginId: 'dsh-cua', tags: ['code', 'shell'] }),
  def('team_task_list', { pluginId: 'official-team', tags: ['team'] }),
]
const ROOT_NAMES = ROOT_DEFS.map((d) => d.name)
const ALL_DEFS: HostToolDef[] = [...ROOT_DEFS, ...PRESET_CORE_DEFS]
const ALL_NAMES = ALL_DEFS.map((d) => d.name)

/** 模拟 DSH standard 预设 31 个官方工具（实际同名 + 占位名），验证不被 maxBaseTools=24 截断。 */
const STANDARD_31_NAMES = [
  ...PRESET_CORE_NAMES,
  'ask_user_question',
  'create_goal',
  'get_goal',
  'update_goal',
  'todo_write',
  'todo_read',
  'job_output',
  'job_wait',
  'skill',
  'skill_read',
  'list_agents',
  'send_message',
  'wait_agent',
  'exit_plan_mode',
  'enter_plan_mode',
  'web_search',
  'web_fetch',
  'read_document',
  'schedule',
]
const STANDARD_DEFS: HostToolDef[] = [
  ...ROOT_DEFS,
  ...PRESET_CORE_DEFS,
  ...STANDARD_31_NAMES.slice(PRESET_CORE_NAMES.length).map((name) =>
    def(name, { official: true, pluginId: 'official-extra', tags: ['generic'] }),
  ),
]

interface TestAgent extends AgentLike {
  sessionId: string
  session: { id: string; header: { cwd: string } }
  ctx: { tools: ToolsScopeFace }
  deny: string[][]
  guards: Array<(e: { name?: string; agent?: unknown }) => unknown>
  preExecute: Array<(exec: unknown, next?: unknown) => Promise<unknown>>
  setVisible: (names: string[]) => void
  visible: () => string[]
}

function makeAgent(id: string, initialVisible: string[]): TestAgent {
  const deny: string[][] = []
  const guards: Array<(e: { name?: string; agent?: unknown }) => unknown> = []
  const preExecute: Array<(exec: unknown, next?: unknown) => Promise<unknown>> = []
  let visible = [...initialVisible]
  const tools: ToolsScopeFace = {
    restrict: (filter) => {
      deny.push([...(filter.deny ?? [])])
      const saved = [...visible]
      const banned = new Set(filter.deny ?? [])
      visible = visible.filter((n) => !banned.has(n))
      return () => {
        visible = saved
      }
    },
    guard: (g) => {
      guards.push(g as (e: { name?: string; agent?: unknown }) => unknown)
      return () => {}
    },
    on: (event, listener) => {
      if (event === 'tools/pre-execute')
        preExecute.push(listener as (exec: unknown, next?: unknown) => Promise<unknown>)
      return () => {}
    },
    getAll: () =>
      visible.map((name) => ({
        name,
        description: `visible ${name}`,
        parameters: {},
      })) as unknown[],
    register: () => () => {},
  }
  return {
    sessionId: id,
    session: { id, header: { cwd: 'C:\\Proj\\V129' } },
    ctx: { tools },
    deny,
    guards,
    preExecute,
    setVisible: (names) => {
      visible = [...names]
    },
    visible: () => [...visible],
  }
}

const tmpDirs: string[] = []
afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
})

interface SetupOptions {
  defs?: HostToolDef[]
  visible?: string[]
  presetId?: string | null
  presetTools?: Record<string, string[]>
  rootTools?: string[]
}

function setup(config: Record<string, unknown> = {}, opts: SetupOptions = {}) {
  const home = mkdtempSync(join(tmpdir(), 'tg-v129-'))
  tmpDirs.push(home)
  const defs = opts.defs ?? ALL_DEFS
  const presetId = opts.presetId === undefined ? 'standard' : opts.presetId
  const core = new GatewayCore({
    config: { workspace: { enabled: false }, ...config },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    stateDir: join(home, 'tool-gateway'),
    capabilities: CAPS,
    toolsSource: () => defs,
    now: () => 1_700_000_000_000,
    ...(presetId === null ? {} : { resolvePresetId: () => presetId }),
  })
  core.refreshPoolFromTools()
  core.setInternalTools(['gateway_tools'])
  core.setHostPresetTools(
    opts.presetTools ?? { standard: PRESET_CORE_NAMES },
    opts.rootTools ?? ROOT_NAMES,
  )
  const agent = makeAgent('A', opts.visible ?? defs.map((d) => d.name))
  return { core, agent, home }
}

const msg = (text: string, stepKey: string) => ({
  stepKey,
  messages: [{ role: 'user', content: [{ type: 'text', text }] }],
})

const guardDeny = (
  agent: TestAgent,
  name: string,
): { reason?: string; info?: { code?: string } } | undefined => {
  const guard = agent.guards.at(-1)
  if (!guard) throw new Error('guard not installed')
  return guard({ name, agent }) as { reason?: string; info?: { code?: string } } | undefined
}

describe('v1.29 preset official toolset config', () => {
  it('defaults on and validates presetToolsetBaseEnabled as a boolean switch', () => {
    expect(DEFAULT_CONFIG.presetToolsetBaseEnabled).toBe(true)
    const off = normalizeConfig({ presetToolsetBaseEnabled: false })
    expect(off.ok).toBe(true)
    expect(off.config.presetToolsetBaseEnabled).toBe(false)
    const bad = normalizeConfig({ presetToolsetBaseEnabled: 'yes' })
    expect(bad.ok).toBe(false)
    expect(bad.errors.some((e) => e.startsWith('config.presetToolsetBaseEnabled'))).toBe(true)
    expect(normalizeConfig({}).config.presetToolsetBaseEnabled).toBe(true)
  })
})

describe('v1.29 resolveBase preset toolset tier', () => {
  it('injects the preset official toolset as the authoritative minimal base without maxBaseTools quota', () => {
    const cfg = normalizeConfig({
      workspace: { enabled: false },
      maxBaseTools: 2,
      baseTools: ['cua_run_code', 'dsh_kb_search', 'team_task_list'],
    }).config
    expect(cfg.presetToolsetBaseEnabled).toBe(true)
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild(ALL_DEFS)
    pool.setInternalTools(['gateway_tools'])
    const universe = new Set(ALL_NAMES)

    const r = resolveBase(pool.current(), cfg, { universe, presetTools: PRESET_CORE_NAMES })
    // 内部入口 → 预设官方工具集（保持宿主顺序、完整不截断）→ 额外显式工具受 maxBaseTools=2 约束
    expect(r.baseSet.slice(0, 1 + PRESET_CORE_NAMES.length)).toEqual([
      'gateway_tools',
      ...PRESET_CORE_NAMES,
    ])
    expect(r.baseSet.slice(1 + PRESET_CORE_NAMES.length)).toEqual(['cua_run_code', 'dsh_kb_search'])
    expect(r.truncated).toBe(true)
    // manual-only 启发式不作用于预设官方工具（如 job_kill 名字含危险词仍随预设加载）
    expect(r.baseSet).toContain('job_kill')

    // 不可用的预设工具进入 suspended，不影响其余预设工具常驻
    pool.reportAvailability({
      toolName: 'workflow',
      available: false,
      revision: 1,
      checkedAt: 't',
    })
    const r2 = resolveBase(pool.current(), cfg, { universe, presetTools: PRESET_CORE_NAMES })
    expect(r2.suspended).toContain('workflow')
    expect(r2.baseSet).not.toContain('workflow')
    expect(r2.baseSet).toContain('pwsh')
    expect(r2.baseSet).toContain('job_kill')

    // deactivate / universe 外 / 未注册的预设工具被跳过
    const r3 = resolveBase(pool.current(), cfg, {
      universe,
      presetTools: [...PRESET_CORE_NAMES, 'ghost'],
      excluded: new Set(['write']),
    })
    expect(r3.baseSet).not.toContain('write')
    expect(r3.baseSet).not.toContain('ghost')
    const r4 = resolveBase(pool.current(), cfg, {
      universe: new Set(['gateway_tools', 'pwsh']),
      presetTools: PRESET_CORE_NAMES,
    })
    expect(r4.baseSet).toEqual(['gateway_tools', 'pwsh'])
  })

  it('falls back to the legacy read-only official core base when disabled or outside open admission', () => {
    const pool = new PoolRegistry(DEFAULT_CONFIG, { now: () => 1000 })
    pool.rebuild(ALL_DEFS)
    pool.setInternalTools(['gateway_tools'])
    const universe = new Set(ALL_NAMES)

    const off = normalizeConfig({
      workspace: { enabled: false },
      presetToolsetBaseEnabled: false,
    }).config
    const rOff = resolveBase(pool.current(), off, { universe, presetTools: PRESET_CORE_NAMES })
    expect(rOff.baseSet).not.toContain('pwsh')
    expect(rOff.baseSet).not.toContain('job_kill')
    expect(rOff.baseSet).toContain('readFile')
    expect(rOff.baseSet).toContain('readImage')
    expect(rOff.baseSet).toContain('glob')
    expect(rOff.baseSet).toContain('grep')
    expect(rOff.baseSet.length).toBeLessThanOrEqual(5)

    const legacy = normalizeConfig({
      workspace: { enabled: false },
      admissionPolicy: 'legacy-cap',
      dynamicBudgetEnabled: false,
    }).config
    const rLegacy = resolveBase(pool.current(), legacy, {
      universe,
      presetTools: PRESET_CORE_NAMES,
    })
    expect(rLegacy.baseSet).not.toContain('pwsh')

    const passThrough = normalizeConfig({
      workspace: { enabled: false },
      unmanagedPolicy: 'pass-through',
    }).config
    const rPass = resolveBase(pool.current(), passThrough, {
      universe,
      presetTools: PRESET_CORE_NAMES,
    })
    expect(rPass.baseSet).not.toContain('pwsh')
  })
})

describe('v1.29 session minimal toolset = preset official toolset', () => {
  it('minimal preset exposes pwsh from the start (no NOT_ACTIVE) while root/community tools stay dynamic', async () => {
    const { core, agent } = setup(
      {},
      {
        presetId: 'minimal',
        presetTools: { minimal: ['pwsh', 'readImage'] },
        rootTools: ROOT_NAMES,
        // minimal 预设真实作用域：仅 pwsh/readImage + 根作用域工具（不含 standard 专属的 readFile/glob/grep）
        visible: [
          'gateway_tools',
          'dsh_kb_search',
          'cua_run_code',
          'team_task_list',
          'pwsh',
          'readImage',
        ],
      },
    )
    core.onAgentCreated(agent)
    // 预置首步约束：pwsh/readImage 与内部入口可见，第三方根工具保持隐藏
    expect(agent.visible()).toEqual(expect.arrayContaining(['gateway_tools', 'pwsh', 'readImage']))
    expect(agent.visible()).not.toContain('dsh_kb_search')
    expect(agent.visible()).not.toContain('cua_run_code')

    await core.onPreStep(agent, msg('用 pwsh 执行命令', 'm1'))
    const s = core.status('A').session!
    expect(s.presetId).toBe('minimal')
    expect(s.presetToolsetCount).toBe(2)
    expect(s.presetToolsetApplied).toBe(true)
    expect(s.presetToolsetBaseCount).toBe(2)
    expect(s.baseSet).toEqual(['gateway_tools', 'pwsh', 'readImage'])
    expect(s.activeSet).toContain('pwsh')
    expect(s.activeSet).toContain('readImage')

    // 频繁调用的预设工具 pwsh 直接放行，不再 NOT_ACTIVE
    expect(guardDeny(agent, 'pwsh')).toBeUndefined()
    expect(guardDeny(agent, 'readImage')).toBeUndefined()
    // 非预设工具继续走动态方案：先 NOT_ACTIVE，下一步按隐藏调用反馈精确放行
    expect(guardDeny(agent, 'dsh_kb_search')?.info?.code).toBe('NOT_ACTIVE')
    expect(agent.visible()).not.toContain('cua_run_code')

    await core.onPreStep(agent, msg('继续', 'm2'))
    const after = core.status('A').session!
    expect(after.activeSet).toContain('dsh_kb_search')
    // 未被调用的其余非预设工具保持隐藏，不随反馈一起放行
    expect(after.activeSet).not.toContain('cua_run_code')

    expect(core.explain('A', 'pwsh')?.baseCandidate).toBe(true)
    const entries = core.poolEntries('A')
    expect(entries.find((e) => e.name === 'pwsh')?.baseCandidate).toBe(true)
    expect(entries.find((e) => e.name === 'dsh_kb_search')?.baseCandidate).toBe(false)
  })

  it('standard preset (31 official tools) loads completely beyond maxBaseTools=24 and honours the switch', async () => {
    const { core, agent } = setup(
      {},
      {
        defs: STANDARD_DEFS,
        visible: STANDARD_DEFS.map((d) => d.name),
        presetId: 'standard',
        presetTools: { standard: STANDARD_31_NAMES },
        rootTools: ROOT_NAMES,
      },
    )
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    let s = core.status('A').session!
    expect(s.presetToolsetCount).toBe(31)
    expect(s.presetToolsetApplied).toBe(true)
    expect(s.presetToolsetBaseCount).toBe(31)
    expect(s.baseSet.length).toBe(32)
    for (const name of STANDARD_31_NAMES) expect(s.baseSet).toContain(name)
    expect(s.activeSet).not.toContain('dsh_kb_search')
    expect(guardDeny(agent, 'pwsh')).toBeUndefined()
    expect(guardDeny(agent, 'write')).toBeUndefined()

    // 热关闭开关：下一步基础集回退为官方只读核心
    expect(core.patchConfig({ presetToolsetBaseEnabled: false }).ok).toBe(true)
    await core.onPreStep(agent, msg('', 's2'))
    s = core.status('A').session!
    expect(s.baseSet).not.toContain('pwsh')
    expect(s.baseSet.length).toBeLessThanOrEqual(5)
    expect(s.presetToolsetApplied).toBeUndefined()
    // 已激活工具默认保持（activeSet 单调），不再由预设层自动常驻
    expect(s.presetToolsetCount).toBe(31)

    // 热开启：下一步预设官方工具集重新进入基础集与活跃集
    expect(core.patchConfig({ presetToolsetBaseEnabled: true }).ok).toBe(true)
    await core.onPreStep(agent, msg('', 's3'))
    s = core.status('A').session!
    expect(s.baseSet).toContain('pwsh')
    expect(s.presetToolsetApplied).toBe(true)
    expect(s.presetToolsetBaseCount).toBe(31)
  })

  it('excludes root-scope plugin tools shared by the host preset scope (real acquireScope shape)', async () => {
    // 真实宿主 acquireScope(presetId).getAll 会同时返回预设自身官方工具 + 根作用域插件工具
    // （第三方/社区插件、内部入口等，见 A/B 沙箱实测）；预设官方工具集必须剔除根作用域工具，
    // 否则第三方根插件会被误并入最小常驻集，破坏 progressive 动态方案。
    const probeDefs: HostToolDef[] = [
      def('probe_echo', { pluginId: 'third-party-probe', tags: ['probe'] }),
      def('probe_read', { pluginId: 'third-party-probe', tags: ['probe'] }),
    ]
    const rootTools = [...ROOT_NAMES, 'probe_echo', 'probe_read']
    // 宿主预设映射 = 根作用域可见工具 ∪ 预设官方工具（顺序与真实 acquireScope 一致：根级在前）
    const presetScope = [...rootTools, ...PRESET_CORE_NAMES]
    const { core, agent } = setup(
      {},
      {
        defs: [...ALL_DEFS, ...probeDefs],
        visible: presetScope,
        presetId: 'standard',
        presetTools: { standard: presetScope },
        rootTools,
      },
    )
    core.onAgentCreated(agent)
    // 预置首步约束：预设官方工具与内部入口可见，根级第三方/社区工具保持隐藏
    expect(agent.visible()).toEqual(expect.arrayContaining(['gateway_tools', ...PRESET_CORE_NAMES]))
    expect(agent.visible()).not.toContain('probe_echo')
    expect(agent.visible()).not.toContain('probe_read')
    expect(agent.visible()).not.toContain('dsh_kb_search')
    expect(agent.visible()).not.toContain('cua_run_code')

    await core.onPreStep(agent, msg('', 'root1'))
    const s = core.status('A').session!
    expect(s.presetToolsetCount).toBe(PRESET_CORE_NAMES.length)
    expect(s.presetToolsetApplied).toBe(true)
    expect(s.presetToolsetBaseCount).toBe(PRESET_CORE_NAMES.length)
    expect(s.baseSet).toEqual(['gateway_tools', ...PRESET_CORE_NAMES])
    expect(s.activeSet).not.toContain('probe_echo')
    expect(s.activeSet).not.toContain('team_task_list')
    expect(guardDeny(agent, 'pwsh')).toBeUndefined()
    expect(guardDeny(agent, 'probe_echo')?.info?.code).toBe('NOT_ACTIVE')

    // 根级第三方工具仍按动态方案：隐藏调用反馈下一步精确放行，未被调用的根工具保持隐藏
    await core.onPreStep(agent, msg('继续', 'root2'))
    const after = core.status('A').session!
    expect(after.activeSet).toContain('probe_echo')
    expect(after.activeSet).not.toContain('probe_read')
    expect(core.explain('A', 'pwsh')?.baseCandidate).toBe(true)
    expect(core.explain('A', 'probe_echo')?.baseCandidate).toBe(false)
  })

  it('re-primes sessions before their first step when the preset mapping arrives late', async () => {
    const { core, agent } = setup(
      {},
      {
        presetId: 'standard',
        presetTools: {},
        rootTools: [],
      },
    )
    core.onAgentCreated(agent)
    // 映射未到达：保守只加载官方只读核心，不把未知作用域工具并入最小常驻集
    expect(agent.visible()).not.toContain('pwsh')
    expect(agent.visible()).toEqual(expect.arrayContaining(['gateway_tools', 'readFile']))
    expect(guardDeny(agent, 'pwsh')?.info?.code).toBe('NOT_ACTIVE')

    // 宿主采集完成：首步前必须撤旧约束并按预设工具集重预置
    const deniesBefore = agent.deny.length
    core.setHostPresetTools({ standard: PRESET_CORE_NAMES }, ROOT_NAMES)
    expect(core.metrics.snapshot()['preset_toolset_reprime_total'] ?? 0).toBeGreaterThanOrEqual(1)
    expect(agent.deny.length).toBeGreaterThan(deniesBefore)
    expect(agent.visible()).toEqual(expect.arrayContaining(['gateway_tools', ...PRESET_CORE_NAMES]))
    expect(agent.visible()).not.toContain('dsh_kb_search')
    expect(agent.visible()).not.toContain('cua_run_code')
    expect(guardDeny(agent, 'pwsh')).toBeUndefined()

    await core.onPreStep(agent, msg('', 's1'))
    const s = core.status('A').session!
    expect(s.baseSet).toEqual(['gateway_tools', ...PRESET_CORE_NAMES])
    expect(s.presetToolsetBaseCount).toBe(PRESET_CORE_NAMES.length)

    // 已进入步进的会话：映射后续变化只标 needBaseResolve，下一步增量生效，不打断当前约束
    const reprimeBefore = core.metrics.snapshot()['preset_toolset_reprime_total'] ?? 0
    core.setHostPresetTools(
      { standard: PRESET_CORE_NAMES.filter((n) => n !== 'job_kill') },
      ROOT_NAMES,
    )
    expect(core.metrics.snapshot()['preset_toolset_reprime_total'] ?? 0).toBe(reprimeBefore)
    await core.onPreStep(agent, msg('', 's2'))
    expect(core.status('A').session!.baseSet).not.toContain('job_kill')
  })

  it('falls back to the pre-restrict snapshot minus root/exempt/internal when the host has no preset mapping', async () => {
    const visible = ['gateway_tools', 'team_task_list', 'pwsh', 'readImage', 'dsh_kb_search']
    const { core, agent } = setup(
      {},
      {
        defs: ALL_DEFS,
        visible,
        presetId: 'custom',
        presetTools: {},
        rootTools: ['gateway_tools', 'team_task_list'],
      },
    )
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    const s = core.status('A').session!
    // 预快照 − 根作用域 − 内部入口 = 预设专属工具（pwsh/readImage/dsh_kb_search）
    expect(s.baseSet).toEqual(['gateway_tools', 'pwsh', 'readImage', 'dsh_kb_search'])
    expect(s.activeSet).not.toContain('team_task_list')
    expect(guardDeny(agent, 'pwsh')).toBeUndefined()
    expect(guardDeny(agent, 'team_task_list')?.info?.code).toBe('NOT_ACTIVE')
  })

  it('respects user deny, deactivation and restores old snapshots into the new preset base', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v129-persist-'))
    tmpDirs.push(home)
    // 第一轮：v1.28 风格旧快照（baseSet 仅 internal、activeSet 不含 pwsh）
    const v128 = new GatewayCore({
      config: { workspace: { enabled: false } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      stateDir: join(home, 'tool-gateway'),
      capabilities: CAPS,
      toolsSource: () => ALL_DEFS,
      now: () => 1_700_000_010_000,
      resolvePresetId: () => 'standard',
    })
    v128.refreshPoolFromTools()
    v128.setInternalTools(['gateway_tools'])
    const agentOld = makeAgent('A', ALL_NAMES)
    v128.onAgentCreated(agentOld)
    await v128.onPreStep(agentOld, msg('', 'old1'))
    expect(v128.status('A').session!.baseSet).not.toContain('pwsh')
    await v128.dispose()

    // 第二轮：v1.29 加载旧快照（persistence 默认启用），下一步按新预设工具集重算基础集
    const core = new GatewayCore({
      config: { workspace: { enabled: false } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      stateDir: join(home, 'tool-gateway'),
      capabilities: CAPS,
      toolsSource: () => ALL_DEFS,
      now: () => 1_700_000_020_000,
      resolvePresetId: () => 'standard',
    })
    core.refreshPoolFromTools()
    core.setInternalTools(['gateway_tools'])
    core.setHostPresetTools({ standard: PRESET_CORE_NAMES }, ROOT_NAMES)
    await core.ready()
    const agent = makeAgent('A', ALL_NAMES)
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 'new1'))
    const s = core.status('A').session!
    expect(s.presetToolsetApplied).toBe(true)
    expect(s.baseSet).toEqual(['gateway_tools', ...PRESET_CORE_NAMES])
    expect(s.activeSet).toContain('pwsh')
    expect(guardDeny(agent, 'pwsh')).toBeUndefined()

    // 用户禁用预设工具：立即从活跃集移除且回显 USER_DENIED
    expect(core.deny('A', 'pwsh').ok).toBe(true)
    expect(core.status('A').session!.activeSet).not.toContain('pwsh')
    expect(guardDeny(agent, 'pwsh')?.info?.code).toBe('USER_DENIED')
    expect(core.status('A').session!.presetToolsetBaseCount).toBe(PRESET_CORE_NAMES.length - 1)
    // undeny 后下一步恢复常驻
    expect(core.undeny('A', 'pwsh').ok).toBe(true)
    await core.onPreStep(agent, msg('', 'new2'))
    expect(core.status('A').session!.activeSet).toContain('pwsh')

    // 显式 deactivate 的预设工具不再进入基础集
    const off = core.handleGatewayTools('A', { action: 'deactivate', tools: ['write'] })
    expect(off.results?.[0]?.code).toBe('DEACTIVATED')
    await core.onPreStep(agent, msg('', 'new3'))
    const s3 = core.status('A').session!
    expect(s3.baseSet).not.toContain('write')
    expect(s3.activeSet).not.toContain('write')
    await core.dispose()
    expect(readFileSync(join(home, 'tool-gateway', 'gateway-state.json'), 'utf8')).toContain(
      'gateway_tools',
    )
  })
})

describe('v1.29 panel and contract bindings', () => {
  it('wires the preset toolset switch and session badge into panel sources and contracts', async () => {
    const { readFileSync: read } = await import('node:fs')
    const root = process.cwd()
    const configPage =
      read(join(root, 'src/client/pages/Config.ts'), 'utf8') +
      read(join(root, 'src/client/pages/config/form.ts'), 'utf8')
    expect(configPage).toContain(
      "boolField('presetToolsetBaseEnabled', 'presetToolsetBaseEnabled')",
    )
    expect(configPage).toContain('gateway.config.presetToolsetBase.note')
    const sessionPage = read(join(root, 'src/client/pages/Session.ts'), 'utf8')
    expect(sessionPage).toContain('gateway.session.presetToolset')
    expect(sessionPage).toContain('presetToolsetBaseCount')
    const dict =
      read(join(root, 'src/client/i18n/dict.ts'), 'utf8') +
      read(join(root, 'src/client/i18n/messages.zh.ts'), 'utf8') +
      read(join(root, 'src/client/i18n/messages.en.ts'), 'utf8')
    for (const key of [
      "'gateway.session.presetToolset'",
      "'gateway.session.presetToolsetNote'",
      "'gateway.config.presetToolsetBase.note'",
    ]) {
      // 中英各一份
      expect(dict.split(key).length - 1).toBe(2)
    }
    const types = read(join(root, 'src/client/types.ts'), 'utf8')
    expect(types).toContain('presetToolsetCount?: number')
    expect(types).toContain('presetToolsetApplied?: boolean')
    expect(types).toContain('presetToolsetBaseCount?: number')
    const contracts =
      read(join(root, 'src/contracts.ts'), 'utf8') +
      read(join(root, 'src/contracts/gateway.ts'), 'utf8') +
      read(join(root, 'src/contracts/diagnostics.ts'), 'utf8')
    expect(contracts).toContain('presetToolsetApplied?: boolean')
    expect(contracts).toContain("API_VERSION = '1.36.0'")
    const index =
      read(join(root, 'src/index.ts'), 'utf8') + read(join(root, 'src/plugin-schema.ts'), 'utf8')
    expect(index).toContain('presetToolsetBaseEnabled')
    const dshPlugin = JSON.parse(read(join(root, 'dsh-plugin.json'), 'utf8')) as {
      version: string
    }
    expect(dshPlugin.version).toBe('1.36.0')
  })
})
