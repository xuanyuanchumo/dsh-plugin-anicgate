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

export const DEFS: HostToolDef[] = [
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

export const MANAGED_MANIFEST = {
  schemaVersion: 1 as const,
  plugin: { id: 'p-managed', version: '1.0.0' },
  tool: { name: 'managedTool' },
  tags: ['read'],
}

export const tmpDirs: string[] = []

export interface TestAgent extends AgentLike {
  sessionId: string
  session: { id: string; header: { cwd: string } }
  ctx: { tools: ToolsScopeFace }
  deny: string[][]
  guards: Array<(e: { name?: string; agent?: unknown }) => unknown>
}

export function makeAgent(id: string): TestAgent {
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

export interface Setup {
  core: GatewayCore
  agent: TestAgent
  current: HostToolDef[]
  home: string
}

export function setup(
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

export const msg = (text: string, stepKey: string) => ({
  stepKey,
  messages: [{ role: 'user', content: [{ type: 'text', text }] }],
})

export function cleanupTmpDirs(): void {
  for (const d of tmpDirs.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
}
