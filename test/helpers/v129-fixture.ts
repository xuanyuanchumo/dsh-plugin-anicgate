import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type HostToolDef } from '../../src/pool/pool.js'

import { GatewayCore, type AgentLike } from '../../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../../src/host/adapter.js'
export const CAPS: HostCapabilities = {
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

export const def = (
  name: string,
  extra: Partial<HostToolDef> & { tags?: string[] } = {},
): HostToolDef => ({
  name,
  description: `Tool ${name}`,
  parameters: {},
  ...extra,
})

/** 模拟 standard/cordis 预设的官方工具集（12 个代表工具，含 pwsh/write/edit/job_kill/subagent）。 */
export const PRESET_CORE_DEFS: HostToolDef[] = [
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
export const PRESET_CORE_NAMES = PRESET_CORE_DEFS.map((d) => d.name)

/** 根作用域工具（网关内部入口 + 第三方社区插件 + 官方团队根工具）。 */
export const ROOT_DEFS: HostToolDef[] = [
  def('gateway_tools', { tags: ['tool', 'discovery'] }),
  def('dsh_kb_search', { pluginId: 'dsh-plugin-dev-kb', tags: ['knowledge', 'search'] }),
  def('cua_run_code', { pluginId: 'dsh-cua', tags: ['code', 'shell'] }),
  def('team_task_list', { pluginId: 'official-team', tags: ['team'] }),
]
export const ROOT_NAMES = ROOT_DEFS.map((d) => d.name)
export const ALL_DEFS: HostToolDef[] = [...ROOT_DEFS, ...PRESET_CORE_DEFS]
export const ALL_NAMES = ALL_DEFS.map((d) => d.name)

/** 模拟 DSH standard 预设 31 个官方工具（实际同名 + 占位名），验证不被 maxBaseTools=24 截断。 */
export const STANDARD_31_NAMES = [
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
export const STANDARD_DEFS: HostToolDef[] = [
  ...ROOT_DEFS,
  ...PRESET_CORE_DEFS,
  ...STANDARD_31_NAMES.slice(PRESET_CORE_NAMES.length).map((name) =>
    def(name, { official: true, pluginId: 'official-extra', tags: ['generic'] }),
  ),
]

export interface TestAgent extends AgentLike {
  sessionId: string
  session: { id: string; header: { cwd: string } }
  ctx: { tools: ToolsScopeFace }
  deny: string[][]
  guards: Array<(e: { name?: string; agent?: unknown }) => unknown>
  preExecute: Array<(exec: unknown, next?: unknown) => Promise<unknown>>
  setVisible: (names: string[]) => void
  visible: () => string[]
}

export function makeAgent(id: string, initialVisible: string[]): TestAgent {
  const deny: string[][] = []
  const guards: Array<(e: { name?: string; agent?: unknown }) => unknown> = []
  const preExecute: Array<(exec: unknown, next?: unknown) => Promise<unknown>> = []
  let visible = [...initialVisible]
  const baseVisible = [...initialVisible]
  const restrictions: Array<Set<string>> = []
  const recompute = (): void => {
    visible = baseVisible.filter((n) => restrictions.every((deny) => !deny.has(n)))
  }
  const tools: ToolsScopeFace = {
    restrict: (filter) => {
      deny.push([...(filter.deny ?? [])])
      const banned = new Set(filter.deny ?? [])
      restrictions.push(banned)
      recompute()
      return () => {
        const idx = restrictions.indexOf(banned)
        if (idx >= 0) restrictions.splice(idx, 1)
        recompute()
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
      baseVisible.length = 0
      baseVisible.push(...names)
      restrictions.length = 0
      visible = [...names]
    },
    visible: () => [...visible],
  }
}

export const tmpDirs: string[] = []
export function cleanupTmpDirs(): void {
  for (const d of tmpDirs.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}

export interface SetupOptions {
  defs?: HostToolDef[]
  visible?: string[]
  presetId?: string | null
  presetTools?: Record<string, string[]>
  rootTools?: string[]
}

export function setup(config: Record<string, unknown> = {}, opts: SetupOptions = {}) {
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

export const msg = (text: string, stepKey: string) => ({
  stepKey,
  messages: [{ role: 'user', content: [{ type: 'text', text }] }],
})

export const guardDeny = (
  agent: TestAgent,
  name: string,
): { reason?: string; info?: { code?: string } } | undefined => {
  const guard = agent.guards.at(-1)
  if (!guard) throw new Error('guard not installed')
  return guard({ name, agent }) as { reason?: string; info?: { code?: string } } | undefined
}
