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

export const tmpDirs: string[] = []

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
    session: { id, header: { cwd: 'C:\\Proj\\P' } },
    ctx: { tools },
    deny,
    guards,
    preExecute,
    setVisible: (names) => {
      // 模拟宿主 own/include 强制广告：直接替换可见集并清空旧过滤帧（真实限制对宿主自有工具无效）。
      baseVisible.length = 0
      baseVisible.push(...names)
      restrictions.length = 0
      visible = [...names]
    },
    visible: () => [...visible],
  }
}

export function makeDefs(): HostToolDef[] {
  const defs: HostToolDef[] = [
    {
      name: 'gateway_tools',
      description: 'Discover and activate host tools on demand',
      parameters: {},
      tags: ['tool', 'discovery'],
    },
    {
      name: 'readFile',
      description: 'Read a text file from the workspace',
      parameters: {},
      tags: ['read', 'file'],
      official: true,
      pluginId: 'official-core',
    },
    {
      name: 'readImage',
      description: 'Read an image file from the workspace',
      parameters: {},
      tags: ['read', 'media', 'image'],
      official: true,
      pluginId: 'official-core',
    },
    {
      name: 'glob',
      description: 'Find files by glob pattern',
      parameters: {},
      tags: ['search', 'glob'],
      official: true,
      pluginId: 'official-core',
    },
    {
      name: 'grep',
      description: 'Search file contents with a regex',
      parameters: {},
      tags: ['search', 'grep'],
      official: true,
      pluginId: 'official-core',
    },
    {
      name: 'readMore',
      description: 'Read extra content from workspace',
      parameters: {},
      tags: ['read', 'file'],
      official: false,
      pluginId: 'third-party',
    },
    {
      name: 'pwsh',
      description: 'Run PowerShell commands',
      parameters: {},
      tags: ['shell', 'exec'],
      pluginId: 'official-core',
    },
    {
      name: 'write',
      description: 'Write content to a file',
      parameters: {},
      tags: ['write', 'file'],
      pluginId: 'official-core',
    },
    {
      name: 'edit',
      description: 'Edit an existing file',
      parameters: {},
      tags: ['write', 'file'],
      pluginId: 'official-core',
    },
    {
      name: 'apply_patch',
      description: 'Apply a patch to workspace files',
      parameters: {},
      tags: ['write', 'file'],
      pluginId: 'official-core',
    },
    {
      name: 'subagent',
      description: 'Delegate a task to a subagent',
      parameters: {},
      tags: ['agent', 'task'],
      pluginId: 'official-core',
    },
    {
      name: 'workflow',
      description: 'Run a multi-step workflow',
      parameters: {},
      tags: ['agent', 'task'],
      pluginId: 'official-core',
    },
    {
      name: 'mcp__github__get_tag',
      description: 'Get github release tags',
      parameters: {},
      tags: ['git', 'web'],
      pluginId: 'dsh-mcp-connector',
    },
    {
      name: 'dsh_kb_search',
      description: 'Search the knowledge base',
      parameters: {},
      tags: ['knowledge', 'search'],
      pluginId: 'dsh-plugin-dev-kb',
    },
    {
      name: 'dsh_kb_read',
      description: 'Read a knowledge base entry',
      parameters: {},
      tags: ['knowledge', 'read'],
      pluginId: 'dsh-plugin-dev-kb',
    },
    {
      name: 'gitkb_search',
      description: 'Search git knowledge base',
      parameters: {},
      tags: ['git', 'knowledge'],
      pluginId: 'dsh-plugin-git-dev-kb',
    },
    {
      name: 'env_get',
      description: 'Read an environment variable',
      parameters: {},
      tags: ['env', 'read'],
      pluginId: 'dsh-env',
    },
    {
      name: 'runtime_info',
      description: 'Inspect runtime information',
      parameters: {},
      tags: ['runtime', 'read'],
      pluginId: 'dsh-env',
    },
    {
      name: 'writeSibling',
      description: 'Write sibling helper from same plugin',
      parameters: {},
      tags: ['write', 'helper'],
      pluginId: 'official-core',
    },
    {
      name: 'cua_run_code',
      description: 'Run code with computer use bindings',
      parameters: {},
      tags: ['code', 'shell'],
      pluginId: 'dsh-cua',
    },
  ]
  for (let i = 0; i < 290; i += 1)
    defs.push({
      name: `plugin_tool_${i}`,
      description: `Generic third-party tool ${i} for long session workload`,
      parameters: {},
      tags: ['generic'],
      pluginId: `third-party-${i % 7}`,
    })
  return defs
}

export const DEFS = makeDefs()
export const ALL_NAMES = DEFS.map((d) => d.name)

export interface Setup {
  core: GatewayCore
  agent: TestAgent
  home: string
  presetRef: { id: string | null }
}

export function setup(
  config: Record<string, unknown> = {},
  opts: {
    defs?: HostToolDef[]
    visible?: string[]
    presetId?: string | null
    presetTools?: Record<string, string[]>
    rootTools?: string[]
  } = {},
): Setup {
  const home = mkdtempSync(join(tmpdir(), 'tg-v124-'))
  tmpDirs.push(home)
  const defs = opts.defs ?? DEFS
  const presetRef = { id: opts.presetId === undefined ? 'cordis' : opts.presetId }
  const core = new GatewayCore({
    config: { workspace: { enabled: false }, ...config },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    capabilities: CAPS,
    toolsSource: () => defs,
    now: () => 1_700_000_000_000,
    resolvePresetId: () => presetRef.id,
  })
  core.refreshPoolFromTools()
  core.setInternalTools(['gateway_tools'])
  // v1.29：预设官方工具集默认按宿主预设最小集（4 个只读官方核心）建模；其余工具视为非预设工具保持动态方案。
  core.setHostPresetTools(
    opts.presetTools ?? { cordis: ['readFile', 'readImage', 'glob', 'grep'] },
    opts.rootTools ?? [],
  )
  const agent = makeAgent('A', opts.visible ?? defs.map((d) => d.name))
  return { core, agent, home, presetRef }
}

export const msg = (text: string, stepKey: string) => ({
  stepKey,
  messages: [{ role: 'user', content: [{ type: 'text', text }] }],
})

export function cleanupTmpDirs(): void {
  for (const d of tmpDirs.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}
