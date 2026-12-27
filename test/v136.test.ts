import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { API_VERSION } from '../src/contracts.js'
import { collectHostToolDefs } from '../src/host/tool-scopes.js'
import { PLUGIN_ID } from '../src/plugin-identity.js'
import {
  GatewayCore,
  agentKeyOf,
  buildKeywords as coreBuildKeywords,
  extractMessageText,
  sessionIdOf,
} from '../src/gateway/core.js'
import { GatewayCoreSession } from '../src/gateway/core-session.js'
import { GatewayCoreService } from '../src/gateway/core-service.js'
import { GatewayCorePolicy } from '../src/gateway/core-policy.js'
import { GatewayCoreVisible } from '../src/gateway/core-visible.js'
import { GatewayCoreAgent } from '../src/gateway/core-agent.js'
import { GatewayCorePreStep } from '../src/gateway/core-pre-step.js'
import { GatewayCorePreset } from '../src/gateway/core-preset.js'
import { GatewayCoreConfigPool } from '../src/gateway/core-config-pool.js'
import { GatewayCoreBase } from '../src/gateway/core-base.js'
import { PoolDeclareLayer } from '../src/pool/pool-declare.js'
import { PoolRebuildLayer } from '../src/pool/pool-rebuild.js'
import { PoolRegistryBase } from '../src/pool/pool-base.js'
import { PoolRegistry, buildKeywords as poolBuildKeywords } from '../src/pool/pool.js'
import { buildKeywords as toolDefBuildKeywords } from '../src/pool/tool-def.js'
import { WorkspaceManager } from '../src/workspace/manager.js'
import { WorkspaceManagerView } from '../src/workspace/manager-view.js'
import { WorkspaceManagerBase } from '../src/workspace/manager-base.js'
import { createWorkspaceActions } from '../src/client/pages/workspaces/actions.js'
import { renderWorkspaceEditor } from '../src/client/pages/workspaces/editor.js'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
const lineCount = (rel: string): number => read(rel).split(/\r?\n/).length

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) sourceFiles(rel, out)
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(rel)
  }
  return out
}

describe('v1.36 sixth-round source file split governance', () => {
  it('keeps every src TypeScript file at or below 500 lines', () => {
    const over = sourceFiles('src').filter((rel) => lineCount(rel) > 500)
    expect(over).toEqual([])
  })

  it('splits the gateway core into a single-inheritance domain chain with preserved exports', () => {
    const files = [
      'core.ts',
      'core-helpers.ts',
      'core-base.ts',
      'core-config-pool.ts',
      'core-preset.ts',
      'core-pre-step.ts',
      'core-agent.ts',
      'core-visible.ts',
      'core-policy.ts',
      'core-service.ts',
      'core-session.ts',
    ]
    for (const f of files) expect(lineCount(`src/gateway/${f}`)).toBeLessThanOrEqual(500)
    expect(Object.getPrototypeOf(GatewayCore)).toBe(GatewayCoreSession)
    expect(Object.getPrototypeOf(GatewayCoreSession)).toBe(GatewayCoreService)
    expect(Object.getPrototypeOf(GatewayCoreService)).toBe(GatewayCorePolicy)
    expect(Object.getPrototypeOf(GatewayCorePolicy)).toBe(GatewayCoreVisible)
    expect(Object.getPrototypeOf(GatewayCoreVisible)).toBe(GatewayCoreAgent)
    expect(Object.getPrototypeOf(GatewayCoreAgent)).toBe(GatewayCorePreStep)
    expect(Object.getPrototypeOf(GatewayCorePreStep)).toBe(GatewayCorePreset)
    expect(Object.getPrototypeOf(GatewayCorePreset)).toBe(GatewayCoreConfigPool)
    expect(Object.getPrototypeOf(GatewayCoreConfigPool)).toBe(GatewayCoreBase)
    expect(typeof GatewayCore.prototype.status).toBe('function')
    expect(typeof GatewayCore.prototype.diagnostics).toBe('function')
    expect(typeof agentKeyOf).toBe('function')
    expect(typeof sessionIdOf).toBe('function')
    expect(typeof extractMessageText).toBe('function')
    expect(coreBuildKeywords).toBe(poolBuildKeywords)
    expect(read('src/gateway/core.ts')).toContain("from './core-session.js'")
    expect(read('src/gateway/core-session.ts')).toContain("from './core-service.js'")
    expect(read('src/gateway/core.ts')).not.toContain('class GatewayCoreBase')
  })

  it('splits Workspaces page actions and editor view without hook calls in the view module', () => {
    expect(lineCount('src/client/pages/Workspaces.ts')).toBeLessThanOrEqual(500)
    expect(lineCount('src/client/pages/workspaces/actions.ts')).toBeLessThanOrEqual(500)
    expect(lineCount('src/client/pages/workspaces/editor.ts')).toBeLessThanOrEqual(500)
    const page = read('src/client/pages/Workspaces.ts')
    expect(page).toContain("from './workspaces/actions.js'")
    expect(page).toContain("from './workspaces/editor.js'")
    expect(page).toContain('createWorkspaceActions({')
    expect(page).toContain('renderWorkspaceEditor({')
    expect(page).toContain('export const WorkspacesPage = memo(WorkspacesPageImpl)')
    expect(page).not.toContain('const validateDraft =')
    expect(typeof createWorkspaceActions).toBe('function')
    expect(typeof renderWorkspaceEditor).toBe('function')
    const editor = read('src/client/pages/workspaces/editor.ts')
    expect(editor).toContain('export function renderWorkspaceEditor')
    expect(editor).not.toMatch(/\buse[SMER]\(/)
  })

  it('splits workspace manager and pool registry into layered base/view/declare modules', () => {
    for (const rel of [
      'src/workspace/manager-base.ts',
      'src/workspace/manager-view.ts',
      'src/workspace/manager.ts',
      'src/pool/pool-base.ts',
      'src/pool/pool-rebuild.ts',
      'src/pool/pool-declare.ts',
      'src/pool/pool.ts',
    ]) {
      expect(lineCount(rel)).toBeLessThanOrEqual(500)
    }
    expect(Object.getPrototypeOf(WorkspaceManager)).toBe(WorkspaceManagerView)
    expect(Object.getPrototypeOf(WorkspaceManagerView)).toBe(WorkspaceManagerBase)
    expect(Object.getPrototypeOf(PoolRegistry)).toBe(PoolDeclareLayer)
    expect(Object.getPrototypeOf(PoolDeclareLayer)).toBe(PoolRebuildLayer)
    expect(Object.getPrototypeOf(PoolRebuildLayer)).toBe(PoolRegistryBase)
    expect(poolBuildKeywords).toBe(toolDefBuildKeywords)
    expect(read('src/workspace/manager.ts')).toContain("from './manager-view.js'")
    expect(read('src/workspace/manager.ts')).toContain('export { cmpStr }')
    expect(read('src/pool/pool.ts')).toContain("from './pool-declare.js'")
    expect(read('src/pool/pool.ts')).toContain(
      "export { PoolDeclareLayer } from './pool-declare.js'",
    )
  })

  it('keeps the root entry as a four-piece shell and isolates plugin responsibilities', () => {
    expect(lineCount('src/index.ts')).toBeLessThanOrEqual(40)
    for (const rel of [
      'src/plugin-identity.ts',
      'src/plugin-schema.ts',
      'src/plugin-apply.ts',
      'src/plugin-host.ts',
      'src/plugin-internal-tools.ts',
    ]) {
      expect(lineCount(rel)).toBeLessThanOrEqual(500)
    }
    const index = read('src/index.ts')
    expect(index).toContain("from './plugin-apply.js'")
    expect(index).toContain("from './plugin-schema.js'")
    expect(index).not.toContain('mountBridge')
    expect(index).not.toContain('createHostConfigPersistence')
    expect(read('src/plugin-schema.ts')).toContain('Schema.object({')
    expect(read('src/plugin-apply.ts')).toContain('export function applyPlugin')
    expect(read('src/plugin-apply.ts')).toContain('createHostConfigPersistence')
    expect(read('src/plugin-host.ts')).toContain('export function registerHostEvents')
    expect(read('src/plugin-internal-tools.ts')).toContain(
      'export function createInternalToolsSync',
    )
  })

  it('binds self-registered internal tools to the plugin id after entry shell split', async () => {
    const tools = {
      getAll: () => [
        { name: 'gateway_status', description: 'status' },
        { name: 'gateway_tools', description: 'discover' },
        { name: 'other_tool', description: 'other' },
      ],
    }
    const plain = await collectHostToolDefs({ tools })
    expect(plain.defs.find((d) => d.name === 'gateway_status')?.pluginId ?? null).toBeNull()
    const owned = await collectHostToolDefs({
      tools,
      internalOwners: { gateway_status: PLUGIN_ID, gateway_tools: PLUGIN_ID },
    })
    const status = owned.defs.find((d) => d.name === 'gateway_status')
    expect(status?.pluginId).toBe('dsh-plugin-anicgate')
    expect(status?.explicitPluginId ?? null).toBeNull()
    expect(owned.defs.find((d) => d.name === 'gateway_tools')?.pluginId).toBe('dsh-plugin-anicgate')
    expect(owned.defs.find((d) => d.name === 'other_tool')?.pluginId ?? null).toBeNull()
    expect(read('src/index.ts')).toContain("from './plugin-identity.js'")
    expect(read('src/plugin-apply.ts')).toContain('internalOwners')
  })

  it('keeps version strings in sync for 1.39.0', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version: string }
    expect(pkg.version).toBe('1.39.0')
    expect(manifest.version).toBe('1.39.0')
    expect(API_VERSION).toBe('1.39.0')
    expect(read('src/contracts/diagnostics.ts')).toContain("API_VERSION = '1.39.0'")
    expect(read('src/gateway/core.ts')).toContain("const VERSION = '1.39.0'")
  })
})
