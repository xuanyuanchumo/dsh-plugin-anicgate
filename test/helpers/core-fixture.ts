import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore, type AgentLike } from '../../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../../src/host/adapter.js'
import type { HostToolDef } from '../../src/pool/pool.js'

export const CAPS: HostCapabilities = {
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

export const DEFS: HostToolDef[] = [
  { name: 'a1', description: 'alpha one', parameters: {} },
  { name: 'a2', description: 'alpha two', parameters: {} },
  { name: 'b1', description: 'beta one', parameters: {} },
  { name: 'c1', description: 'gamma one', parameters: {} },
  { name: 'c2', description: 'gamma two', parameters: {} },
  { name: 'd1', description: 'delta one', parameters: {} },
]
export const M: Record<string, string> = {
  a1: 'pa',
  a2: 'pa',
  b1: 'pb',
  c1: 'pc',
  c2: 'pc',
  d1: 'pd',
}
export const MANIFESTS = Object.entries(M).map(([name, plugin]) => ({
  schemaVersion: 1 as const,
  plugin: { id: plugin, version: '1' },
  tool: { name },
  tags: ['read'],
}))

export type GuardDenial = {
  reason: string
  info?: { name: string; code: string; reason?: string }
}

export interface ScopeLog {
  deny: string[][]
  guards: Array<(e: { name?: string; agent?: unknown }) => string | GuardDenial | undefined>
  preExec: Array<(exec: unknown, next: unknown) => unknown>
}

/** 读取 guard 的结构化拒绝（dsh-tools 0.3+ HostGuardDenial）；允许时返回 undefined。 */
export function denialOf(verdict: unknown): GuardDenial | undefined {
  return verdict && typeof verdict === 'object' ? (verdict as GuardDenial) : undefined
}
export function scopeTools(log: ScopeLog, extra: Partial<ToolsScopeFace> = {}): ToolsScopeFace {
  return {
    restrict: (filter) => {
      log.deny.push([...(filter.deny ?? [])])
      return () => {}
    },
    guard: (g) => {
      log.guards.push(g)
      return () => {}
    },
    on: (ev, listener) => {
      if (ev === 'tools/pre-execute')
        log.preExec.push(listener as (exec: unknown, next: unknown) => unknown)
      return () => {}
    },
    getAll: () => [],
    register: () => () => {},
    ...extra,
  }
}

export const tmpDirs: string[] = []
export function makeCore(
  config: Record<string, unknown> = {},
  capabilities: HostCapabilities = CAPS,
): GatewayCore {
  const home = mkdtempSync(join(tmpdir(), 'tg-core-'))
  tmpDirs.push(home)
  const core = new GatewayCore({
    config: { admissionPolicy: 'legacy-cap', ...config },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    capabilities,
    toolsSource: () => DEFS,
    now: () => 1_700_000_000_000,
  })
  core.refreshPoolFromTools()
  for (const m of MANIFESTS) core.declare(m as never)
  return core
}

export interface TestAgent extends AgentLike {
  sessionId: string
  session: { id: string; header: { cwd: string } }
  ctx: { tools: ToolsScopeFace }
  log: ScopeLog
}
export function makeAgent(id: string, cwd: string): TestAgent {
  const log: ScopeLog = { deny: [], guards: [], preExec: [] }
  return {
    sessionId: id,
    session: { id, header: { cwd } },
    ctx: { tools: scopeTools(log) },
    log,
  }
}

export const msg = (text: string) => ({
  stepKey: undefined,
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
