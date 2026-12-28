import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore } from '../src/gateway/core.js'
import { HostAdapter, type EventSubscribe, type HookHandlers } from '../src/host/adapter.js'
import {
  CAPS,
  DEFS,
  MANIFESTS,
  cleanupTmpDirs,
  denialOf,
  makeAgent,
  tmpDirs,
  type TestAgent,
} from './helpers/core-fixture.js'

afterEach(() => {
  cleanupTmpDirs()
})

type PreExecuteListener = (exec: unknown, next: () => Promise<unknown>) => Promise<unknown>

function makeGlobalCore(config: Record<string, unknown> = {}) {
  const home = mkdtempSync(join(tmpdir(), 'tg-v142-'))
  tmpDirs.push(home)
  const listeners = new Set<PreExecuteListener>()
  const hostOn: EventSubscribe = (event, listener) => {
    if (event === 'tools/pre-execute') {
      const fn = listener as PreExecuteListener
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    }
    return () => {}
  }
  const core = new GatewayCore({
    config: {
      admissionPolicy: 'open',
      baseTools: [],
      allowEmptyBase: true,
      autoUnlock: true,
      workspace: { autoPull: { mode: 'off' } },
      ...config,
    },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    capabilities: CAPS,
    toolsSource: () => DEFS,
    hostOn,
    now: () => 1_700_000_000_000,
  })
  core.refreshPoolFromTools()
  for (const m of MANIFESTS) core.declare(m as never)
  return { core, listeners, home }
}

async function runPreExecute(listeners: Set<PreExecuteListener>, exec: Record<string, unknown>) {
  let index = 0
  const next = async (): Promise<unknown> => {
    const listener = [...listeners][index]
    index += 1
    if (!listener) return { kind: 'allow' }
    return await listener(exec, next)
  }
  return await next()
}

function lastDeny(agent: TestAgent): string[] {
  return agent.log.deny[agent.log.deny.length - 1] ?? []
}

describe('v1.42 multi-session pre-execute isolation and deferred host mutations', () => {
  it('registers one global pre-execute listener and routes by exec.agent without cross-session state', async () => {
    const { core, listeners } = makeGlobalCore()
    expect(listeners.size).toBe(1)
    const a = makeAgent('MA', 'C:\\W\\MA')
    const b = makeAgent('MB', 'C:\\W\\MB')
    await core.onPreStep(a, { messages: [], stepKey: 'ma1' })
    await core.onPreStep(b, { messages: [], stepKey: 'mb1' })
    // v1.41 及之前：每个会话都会再挂一个 root ctx 全局监听（此处应为 3）
    expect(listeners.size).toBe(1)

    const firstA = await runPreExecute(listeners, { name: 'b1', agent: a })
    expect(firstA).toMatchObject({
      kind: 'deny',
      info: { name: 'GatewayHiddenToolError', code: 'NOT_ACTIVE' },
    })
    expect(core.sessionState('MA')?.activeSet.has('b1')).toBe(true)
    expect(core.sessionState('MB')?.activeSet.has('b1')).toBe(false)
    expect(core.sessionState('MB')?.feedbackQueue).toEqual([])

    const retryA = await runPreExecute(listeners, { name: 'b1', agent: a })
    expect(retryA).toEqual({ kind: 'allow' })
    await Promise.resolve()
    expect(lastDeny(a)).not.toContain('b1')
    expect(lastDeny(b)).toContain('b1')

    const firstB = await runPreExecute(listeners, { name: 'b1', agent: b })
    expect(firstB).toMatchObject({ kind: 'deny', info: { code: 'NOT_ACTIVE' } })
    expect(core.sessionState('MB')?.activeSet.has('b1')).toBe(true)

    const audits = core.auditLog.list()
    expect(audits.filter((e) => e.kind === 'hidden_call_blocked' && e.tool === 'b1')).toHaveLength(
      2,
    )
    expect(audits.filter((e) => e.kind === 'feedback_unlock' && e.tool === 'b1')).toHaveLength(2)

    // 每会话 guard 仅处理自身 Agent；收到其他 Agent 的载荷时保守放行，避免共享 scope 误杀
    const guardA = a.log.guards[0]!
    expect(guardA({ name: 'a1', agent: b })).toBeUndefined()
    expect(denialOf(guardA({ name: 'a1', agent: a }))?.info?.code).toBe('NOT_ACTIVE')
    await Promise.resolve()
    await Promise.resolve()
    expect(lastDeny(a)).not.toContain('a1')
    expect(lastDeny(b)).not.toContain('b1')

    const disposePromise = core.dispose()
    expect(listeners.size).toBe(0)
    await disposePromise
  })

  it('forwards unknown or missing execution agents without cross-blocking', async () => {
    const { core, listeners } = makeGlobalCore()
    const a = makeAgent('UA', 'C:\\W\\UA')
    await core.onPreStep(a, { messages: [], stepKey: 'ua1' })
    expect(await runPreExecute(listeners, { name: 'b1', agent: { sessionId: 'ghost' } })).toEqual({
      kind: 'allow',
    })
    expect(await runPreExecute(listeners, { name: 'b1' })).toEqual({ kind: 'allow' })
    expect(core.sessionState('UA')?.activeSet.has('b1')).toBe(false)
    expect(core.auditLog.list().filter((e) => e.kind === 'hidden_call_blocked')).toHaveLength(0)
    await core.dispose()
  })

  it('defers restrict sync out of the hook stack and coalesces same-tick feedback unlocks', async () => {
    const { core, listeners } = makeGlobalCore()
    const a = makeAgent('DA', 'C:\\W\\DA')
    await core.onPreStep(a, { messages: [], stepKey: 'da1' })
    let restrictCalls = 0
    const original = a.ctx.tools.restrict!
    a.ctx.tools.restrict = (filter) => {
      restrictCalls += 1
      return original(filter)
    }
    const listener = [...listeners][0]!
    const next = async () => ({ kind: 'allow' })
    const p1 = listener({ name: 'a1', agent: a }, next)
    expect(restrictCalls).toBe(0)
    const p2 = listener({ name: 'a2', agent: a }, next)
    expect(restrictCalls).toBe(0)
    expect(await p1).toMatchObject({ kind: 'deny', info: { code: 'NOT_ACTIVE' } })
    expect(await p2).toMatchObject({ kind: 'deny', info: { code: 'NOT_ACTIVE' } })
    await Promise.resolve()
    await Promise.resolve()
    expect(restrictCalls).toBe(1)
    const state = core.sessionState('DA')!
    expect(state.activeSet.has('a1')).toBe(true)
    expect(state.activeSet.has('a2')).toBe(true)
    expect(state.appliedNames).toContain('a1')
    expect(state.appliedNames).toContain('a2')
    await core.dispose()
  })

  it('contains internal pre-execute errors as fail-open or fail-closed structured results', async () => {
    for (const failMode of ['open', 'closed'] as const) {
      const { core, listeners } = makeGlobalCore({ failMode })
      const a = makeAgent(`E${failMode}`, `C:\\W\\E${failMode}`)
      await core.onPreStep(a, { messages: [], stepKey: `e-${failMode}` })
      ;(core as unknown as { hiddenCallVerdict: () => never }).hiddenCallVerdict = () => {
        throw new Error('boom')
      }
      const result = await runPreExecute(listeners, { name: 'a1', agent: a })
      if (failMode === 'closed') {
        expect(result).toMatchObject({
          kind: 'deny',
          info: { name: 'GatewayHiddenToolError', code: 'INTERNAL_ERROR' },
        })
      } else {
        expect(result).toEqual({ kind: 'allow' })
      }
      expect(core.metrics.snapshot()['pre_execute_error_total']).toBe(1)
      await core.dispose()
    }
  })

  it('adapter catches handler exceptions in guard and legacy pre-execute without throwing', async () => {
    const adapter = new HostAdapter()
    const agent = makeAgent('AD', 'C:\\W\\AD')
    const errors: string[] = []
    const handlers: HookHandlers = {
      onHiddenCall: () => {
        throw new Error('boom hidden')
      },
      onVisibleCall: () => {
        throw new Error('boom visible')
      },
      onError: (scope) => errors.push(scope),
    }
    const disposers = adapter.installHooks(agent.ctx.tools, handlers, {
      guardEnabled: true,
      failClosedOnError: true,
    })
    const guard = denialOf(agent.log.guards[0]!({ name: 'b1', agent }))
    expect(guard?.info?.code).toBe('INTERNAL_ERROR')
    const pre = await (
      agent.log.preExec[0] as (exec: unknown, next: () => Promise<unknown>) => Promise<unknown>
    )({ name: 'b1', agent }, async () => ({ kind: 'allow' }))
    expect(pre).toMatchObject({
      kind: 'deny',
      info: { name: 'GatewayHiddenToolError', code: 'INTERNAL_ERROR' },
    })
    expect(errors).toEqual(['guard', 'pre-execute'])
    for (const dispose of disposers) dispose()

    const agent2 = makeAgent('AD2', 'C:\\W\\AD2')
    adapter.installHooks(agent2.ctx.tools, handlers, {
      guardEnabled: true,
      listenPreExecute: false,
    })
    expect(agent2.log.guards).toHaveLength(1)
    expect(agent2.log.preExec).toHaveLength(0)
  })
})
