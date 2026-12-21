/**
 * v1.16 性能基准：500 工具池（GW-NFR-001 / R-10）
 * - 校验 maxPoolTools=500 上限下池构建与每步决策不出现病态退化；
 * - 阈值取保守上界（覆盖低配 CI），实测值打印在测试输出并记录于 docs/06。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities } from '../src/host/adapter.js'

const CAPS: HostCapabilities = {
  restrict: true,
  guard: false,
  preExecute: false,
  toolsChange: true,
  preStep: true,
  getAll: true,
  schemas: false,
  rootRead: true,
  deferLoading: false,
  tokenCounter: false,
  webServer: false,
  workingDirectory: false,
}

const tmpDirs: string[] = []
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function p95(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

describe('500-tool performance baseline (v1.16)', () => {
  it('builds a 500-tool pool and evaluates 100 steps within conservative budgets', async () => {
    const home = mkdtempSync(join(tmpdir(), 'anicgate-perf-'))
    tmpDirs.push(home)
    const total = 500
    const names = Array.from({ length: total }, (_, i) => `perf_${String(i).padStart(3, '0')}`)
    const defs = names.map((name, i) => ({
      name,
      description: `benchmark tool ${i} for reading files and inspecting workspace state`,
      parameters: { type: 'object', properties: { path: { type: 'string' } } },
      tags: ['read', 'file'],
    }))
    const core = new GatewayCore({
      config: {
        enabled: true,
        mode: 'scope-restrict',
        maxPoolTools: total,
        baseTools: names.slice(0, 24),
        maxBaseTools: 24,
        maxActiveTools: 60,
        maxActiveTokens: 30000,
        autoUnlock: true,
        unlockCooldownSteps: 0,
        filterMode: 'rules+keywords',
        workspace: { enabled: false },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => defs,
      now: () => 1_700_000_000_000,
    })
    for (const name of names) {
      core.declare({
        schemaVersion: 1,
        plugin: { id: 'perf-plugin', version: '1' },
        tool: { name },
        tags: ['read', 'file'],
        keywords: ['benchmark', 'inspect'],
      })
    }
    await core.init()
    core.refreshPoolFromTools()
    core.noteToolsChange()
    const snap = core.refreshPoolFromTools()
    expect(snap.names).toHaveLength(total)
    expect(snap.managedCount).toBe(total)
    expect(snap.overflow).toBe(0)

    const rebuilds: number[] = []
    for (let i = 0; i < 10; i += 1) {
      const t0 = performance.now()
      core.refreshPoolFromTools()
      rebuilds.push(performance.now() - t0)
    }

    const log: { deny: string[][] } = { deny: [] }
    const agent: AgentLike = {
      sessionId: 'perf-session',
      session: { id: 'perf-session', header: { cwd: 'C:\\Perf\\Project' } },
      ctx: {
        tools: {
          restrict: (filter: { deny?: readonly string[] }) => {
            log.deny.push([...(filter.deny ?? [])])
            return () => undefined
          },
          getAll: () => defs,
          register: () => () => undefined,
        },
      },
    }
    const steps: number[] = []
    for (let i = 0; i < 100; i += 1) {
      const t0 = performance.now()
      await core.onPreStep(agent, {
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'read file inspect benchmark' }] },
        ],
        stepKey: `perf-step-${i}`,
      })
      steps.push(performance.now() - t0)
    }
    const status = core.status()
    const session = status.sessions.find((s) => s.steps === 100)
    expect(session).toBeTruthy()
    expect(log.deny.length).toBeGreaterThan(0)
    expect(p95(rebuilds)).toBeLessThan(250)
    expect(p95(steps)).toBeLessThan(100)
    const avg = steps.reduce((a, b) => a + b, 0) / steps.length
    expect(avg).toBeLessThan(50)
    console.log(
      `[perf] 500 tools: pool rebuild avg=${round(rebuilds.reduce((a, b) => a + b, 0) / rebuilds.length)}ms p95=${round(p95(rebuilds))}ms; step avg=${round(avg)}ms p95=${round(p95(steps))}ms`,
    )
    await core.dispose()
  }, 20_000)
})
