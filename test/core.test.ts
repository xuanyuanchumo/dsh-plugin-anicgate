import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore, extractMessageText, agentKeyOf, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'
import type { HostToolDef } from '../src/pool/pool.js'
import { estimateToolTokens } from '../src/cache/fingerprint.js'

const CAPS: HostCapabilities = {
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

const DEFS: HostToolDef[] = [
  { name: 'a1', description: 'alpha one', parameters: {} },
  { name: 'a2', description: 'alpha two', parameters: {} },
  { name: 'b1', description: 'beta one', parameters: {} },
  { name: 'c1', description: 'gamma one', parameters: {} },
  { name: 'c2', description: 'gamma two', parameters: {} },
  { name: 'd1', description: 'delta one', parameters: {} },
]
const M: Record<string, string> = { a1: 'pa', a2: 'pa', b1: 'pb', c1: 'pc', c2: 'pc', d1: 'pd' }
const MANIFESTS = Object.entries(M).map(([name, plugin]) => ({
  schemaVersion: 1 as const,
  plugin: { id: plugin, version: '1' },
  tool: { name },
  tags: ['read'],
}))

type GuardDenial = {
  reason: string
  info?: { name: string; code: string; reason?: string }
}

interface ScopeLog {
  deny: string[][]
  guards: Array<(e: { name?: string; agent?: unknown }) => string | GuardDenial | undefined>
  preExec: Array<(exec: unknown, next: unknown) => unknown>
}

/** 读取 guard 的结构化拒绝（dsh-tools 0.3+ HostGuardDenial）；允许时返回 undefined。 */
function denialOf(verdict: unknown): GuardDenial | undefined {
  return verdict && typeof verdict === 'object' ? (verdict as GuardDenial) : undefined
}
function scopeTools(log: ScopeLog, extra: Partial<ToolsScopeFace> = {}): ToolsScopeFace {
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

const tmpDirs: string[] = []
function makeCore(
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

interface TestAgent extends AgentLike {
  sessionId: string
  session: { id: string; header: { cwd: string } }
  ctx: { tools: ToolsScopeFace }
  log: ScopeLog
}
function makeAgent(id: string, cwd: string): TestAgent {
  const log: ScopeLog = { deny: [], guards: [], preExec: [] }
  return {
    sessionId: id,
    session: { id, header: { cwd } },
    ctx: { tools: scopeTools(log) },
    log,
  }
}

const msg = (text: string) => ({
  stepKey: undefined,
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

describe('pre-step / workspace scenario A,B with a,b,c,d plugins', () => {
  it('runs the full workspace minimal tool set lifecycle', async () => {
    const core = makeCore({
      workspace: {
        autoPull: { mode: 'suggest', minCalls: 2, minSessions: 2, windowDays: 14, cooldownDays: 7 },
      },
    })
    await core.init()
    const agentA = makeAgent('A', 'C:\\Proj\\A')
    const agentB = makeAgent('B', 'C:\\Proj\\B')
    await core.onPreStep(agentA, { ...msg('你好'), stepKey: 'a-step1' })
    await core.onPreStep(agentB, { messages: [], stepKey: 'b-step1' })

    const wsList = core.listWorkspaces()
    expect(wsList.map((w) => w.index)).toEqual(['w1', 'w2'])
    const aEntry = wsList.find((w) => w.pathTail.includes('proj/a'))!
    const bEntry = wsList.find((w) => w.pathTail.includes('proj/b'))!
    expect(aEntry.index).toBe('w1')
    expect(bEntry.index).toBe('w2')

    // 配置：A、B 各自常驻 a 全量 + b 部分；B 禁止 d1
    const putA = await core.putWorkspace(
      aEntry.index,
      { mode: 'custom', pinned: ['a1', 'a2', 'b1'], denied: [] },
      { ifMatch: 0 },
    )
    expect(putA.ok).toBe(true)
    const putB = await core.putWorkspace(
      bEntry.index,
      { mode: 'custom', pinned: ['a1', 'a2', 'b1'], denied: ['d1'] },
      { ifMatch: 0 },
    )
    expect(putB.ok).toBe(true)
    expect(putB.detail?.deniedCount).toBe(1)
    expect(core.listWorkspaces().find((w) => w.index === 'w2')?.configured).toBe(true)

    // 新会话 A2：消息仅提到 c1
    const agentA2 = makeAgent('A2', 'C:\\Proj\\A')
    await core.onPreStep(agentA2, { ...msg('请使用 c1 帮我分析'), stepKey: 'a2-s1' })
    const stA2 = core.sessionState('A2')!
    expect(stA2.workspaceKey).toBe('L:c:/proj/a')
    expect([...stA2.activeSet].sort()).toEqual(['a1', 'a2', 'b1', 'c1'])
    expect(stA2.appliedNames).toEqual(['a1', 'a2', 'b1', 'c1'])
    expect(stA2.pinnedSnapshot).toEqual(['a1', 'a2', 'b1'])
    expect(agentA2.log.deny[0]).toEqual(['c2', 'd1'])
    expect(agentA2.log.guards).toHaveLength(1)
    expect(agentA2.log.guards[0]!({ name: 'c1', agent: agentA2 })).toBeUndefined()
    expect(agentA2.log.guards[0]!({ name: 'a1', agent: agentA2 })).toBeUndefined()

    // 会话缓存：同一步重复触发不重复计步（stepKey 由宿主提供时由 decide 缓存）
    await core.onPreStep(agentA2, { messages: [], stepKey: 'a2-s2' })
    expect(core.sessionState('A2')!.steps).toBe(2)
    expect(core.sessionState('A2')!.cacheHitStreak).toBe(1)

    // 新会话 B2：提到 c2 与 d1
    const agentB2 = makeAgent('B2', 'C:\\Proj\\B')
    await core.onPreStep(agentB2, { ...msg('使用 c2 处理，并尝试 d1'), stepKey: 'b2-s1' })
    const stB2 = core.sessionState('B2')!
    expect([...stB2.activeSet].sort()).toEqual(['a1', 'a2', 'b1', 'c2'])
    const decB2 = core.lastDecision('B2')!
    expect(decB2.blocked).toContainEqual({ name: 'd1', code: 'WORKSPACE_DENIED' })
    expect(agentB2.log.deny[0]).toEqual(['c1', 'd1'])
    const deniedGuard = denialOf(agentB2.log.guards[0]!({ name: 'd1', agent: agentB2 }))
    expect(deniedGuard?.reason).toContain('WORKSPACE_DENIED')
    expect(deniedGuard?.info).toEqual({
      name: 'GatewayHiddenToolError',
      code: 'WORKSPACE_DENIED',
    })
    expect(agentB2.log.guards[0]!({ name: 'c2', agent: agentB2 })).toBeUndefined()
    // 兜底 pre-execute：隐藏调用被拒（WORKSPACE_DENIED），禁止项不得污染反馈队列；可见调用计数
    const denyRes = await agentB2.log.preExec[0]!({ name: 'd1', agent: agentB2 }, async () => ({
      kind: 'allow',
    }))
    expect(denyRes).toMatchObject({
      kind: 'deny',
      info: { name: 'GatewayHiddenToolError', code: 'WORKSPACE_DENIED' },
    })
    expect(core.sessionState('B2')!.feedbackQueue).toEqual([])
    // 工作空间禁止不沉淀为用户禁用（原因码独立，放宽后可恢复）
    expect(core.sessionState('B2')!.denied.has('d1')).toBe(false)
    const allowRes = await agentB2.log.preExec[0]!({ name: 'c2', agent: agentB2 }, async () => ({
      kind: 'allow',
    }))
    expect(allowRes).toEqual({ kind: 'allow' })

    // A 能使用 d 的工具：显式提到 d1 → 正常解锁
    const agentA3 = makeAgent('A3', 'C:\\Proj\\A')
    await core.onPreStep(agentA3, { ...msg('使用 d1 执行'), stepKey: 'a3-s1' })
    expect(core.sessionState('A3')!.activeSet.has('d1')).toBe(true)
    expect(agentA3.log.guards[0]!({ name: 'd1', agent: agentA3 })).toBeUndefined()

    // 状态 / 解释
    const status = core.status('A2')
    expect(status.gateway.version).toBe('1.34.0')
    expect(status.gateway.apiVersion).toBe('1.34.0')
    expect(status.pool.total).toBe(6)
    expect(status.pool.managed).toBe(6)
    expect(status.session?.workspace).toMatchObject({
      index: 'w1',
      mode: 'custom',
      source: 'sessionHeader',
      pinnedCount: 3,
      deniedCount: 0,
    })
    expect(status.session?.pinnedSnapshot).toEqual(['a1', 'a2', 'b1'])
    expect(status.session?.activeSet).toEqual(['a1', 'a2', 'b1', 'c1'])
    expect(status.sessions.map((s) => s.index)).toEqual(expect.arrayContaining(['s1', 's2', 's3']))
    expect(core.status().session).toBeNull()
    expect(core.explain('B2', 'd1')?.blocked?.code).toBe('WORKSPACE_DENIED')
    expect(core.explain('A2', 'c1')?.state).toBe('active')
    expect(core.explain('A2', 'nope')?.state).toBe('unknown')
    expect(core.explain('nobody', 'c1')).toBeNull()
    expect(core.resolveWorkspace('A2')).toEqual({
      index: 'w1',
      mode: 'custom',
      source: 'sessionHeader',
    })
    expect(core.resolveWorkspace('nobody')).toBeNull()

    // 手动控制
    expect(core.unlock('nobody', 'c1')).toEqual({ ok: false, code: 'GW-E-504' })
    expect(core.unlock('A2', 'ghost')).toEqual({ ok: false, code: 'GW-E-305' })
    expect(core.unlock('A2', 'c2')).toEqual({ ok: true, activeSetSize: 5 })
    expect(core.deny('A2', 'c2')).toEqual({ ok: true, activeSetSize: 4 })
    expect(core.unlock('A2', 'c2')).toEqual({ ok: false, code: 'GW-E-303' })
    expect(core.deny('A2', 'ghost')).toEqual({ ok: false, code: 'GW-E-305' })
    expect(core.unlock('B2', 'c1')).toEqual({ ok: true, activeSetSize: 5 })
    expect(core.deny('B2', 'c1')).toEqual({ ok: true, activeSetSize: 4 })
    expect(core.undeny('B2', 'c1').ok).toBe(true)
    expect(core.undeny('A2', 'c2').ok).toBe(true)
    expect(core.deny('nobody', 'c1')).toEqual({ ok: false, code: 'GW-E-504' })
    expect(core.undeny('nobody', 'c1')).toEqual({ ok: false, code: 'GW-E-504' })
    expect(core.unlock(undefined, 'c1')).toEqual({ ok: false, code: 'GW-E-504' })
    expect(core.evaluate('nobody')).toEqual({ ok: false, code: 'GW-E-504' })

    // 自动拉取：B2/B3 两个会话都使用 c2（3 次调用）→ 会话结束评估 → 建议 → 采纳
    const agentB3 = makeAgent('B3', 'C:\\Proj\\B')
    await core.onPreStep(agentB3, { ...msg('使用 c2'), stepKey: 'b3-s1' })
    const preB2 = agentB2.log.preExec[0]!
    await preB2({ name: 'c2', agent: agentB2 }, async () => ({ kind: 'allow' }))
    await preB2({ name: 'c2', agent: agentB2 }, async () => ({ kind: 'allow' }))
    await agentB3.log.preExec[0]!({ name: 'c2', agent: agentB3 }, async () => ({ kind: 'allow' }))
    await core.onAgentDisposed(agentB2)
    expect(core.sessions.get('B2')).toBeUndefined()
    const stB3 = core.sessionState('B3')!
    expect(stB3.workspaceKey).toBe('L:c:/proj/b')
    await core.onAgentDisposed(agentB3)

    const bIndex =
      core.listWorkspaces().find((w) => w.key === undefined && w.pathTail.includes('proj/b'))
        ?.index ?? 'w2'
    let detail = core.getWorkspace(bIndex)!
    expect(detail.configured).toBe(true)
    expect(detail.pendingSuggestions).toBe(1)
    const c2tool = detail.tools.find((t) => t.name === 'c2')!
    expect(c2tool.suggestion).toEqual({ calls: 4, sessions: 2 })
    expect(c2tool.state).toBe('eligible')

    // 采纳建议（If-Match = 当前 revision）
    const rev = detail.revision
    const bad = await core.actWorkspaceSuggestion(bIndex, 'c2', 'accept', { ifMatch: rev + 5 })
    expect(bad).toEqual({ ok: false, code: 'GW-E-609', currentRevision: rev })
    const accepted = await core.actWorkspaceSuggestion(bIndex, 'c2', 'accept', { ifMatch: rev })
    expect(accepted.ok).toBe(true)
    expect(accepted.detail?.revision).toBe(rev + 1)
    expect(accepted.detail?.tools.find((t) => t.name === 'c2')?.state).toBe('pinned')
    expect(accepted.detail?.pendingSuggestions).toBe(0)

    // 新会话 B4 直接继承 pinned（含 adopted c2）
    const agentB4 = makeAgent('B4', 'C:\\Proj\\B')
    await core.onPreStep(agentB4, { messages: [], stepKey: 'b4-s1' })
    expect([...core.sessionState('B4')!.activeSet].sort()).toEqual(['a1', 'a2', 'b1', 'c2'])
    expect(core.sessionState('B4')!.pinnedSnapshot).toEqual(['a1', 'a2', 'b1', 'c2'])

    // 策略收紧（新增 denied c2）→ 已存在会话下一步只减不增；新会话 seed 不含 c2
    detail = core.getWorkspace(bIndex)!
    const tighten = await core.putWorkspace(
      bIndex,
      { denied: ['c2', 'd1'] },
      { ifMatch: detail.revision },
    )
    expect(tighten.ok).toBe(true)
    await core.onPreStep(agentB4, { messages: [], stepKey: 'b4-s2' })
    expect(core.sessionState('B4')!.activeSet.has('c2')).toBe(false)
    expect(core.sessionState('B4')!.activeSet.has('d1')).toBe(false)
    const agentB5 = makeAgent('B5', 'C:\\Proj\\B')
    await core.onPreStep(agentB5, { messages: [], stepKey: 'b5-s1' })
    expect(core.sessionState('B5')!.activeSet.has('c2')).toBe(false)
    expect(core.sessionState('B5')!.workspaceOverBudget).toBe(false)
    expect(core.lastDecision('B5')!.blocked.some((b) => b.code === 'WORKSPACE_PINNED_DENIED')).toBe(
      true,
    )

    // 删除策略 → 恢复 inherit（不再 pin，不再 deny）
    const del = await core.deleteWorkspace(bIndex, { ifMatch: tighten.detail!.revision })
    expect(del.ok).toBe(true)
    expect(del.detail?.mode).toBe('inherit')
    // v1.11：已存在会话在档案删除后同步清空旧 pinnedSnapshot / 预算标记并更新 revision
    await core.onPreStep(agentB4, { messages: [], stepKey: 'b4-s3' })
    expect(core.sessionState('B4')!.pinnedSnapshot).toEqual([])
    expect(core.sessionState('B4')!.workspaceOverBudget).toBe(false)
    expect(core.sessionState('B4')!.workspaceRevision).toBe(core.sessionView('B4')!.revision)
    // 旧已激活工具保持活跃（只减不增），不再因旧 pinnedSnapshot 被重新 seed
    expect(core.sessionState('B4')!.activeSet.has('a2')).toBe(true)
    const agentB6 = makeAgent('B6', 'C:\\Proj\\B')
    await core.onPreStep(agentB6, { ...msg('使用 d1'), stepKey: 'b6-s1' })
    expect(core.sessionState('B6')!.activeSet.has('d1')).toBe(true)
  })

  it('supports preview, session eviction, config patching, events and observe-only', async () => {
    const core = makeCore({ maxSessions: 8, workspace: { autoPull: { mode: 'off' } } })
    await core.init()
    const a1 = makeAgent('S1', 'C:\\W\\One')
    await core.onPreStep(a1, { messages: [], stepKey: '1' })
    const pv = core.previewWorkspace('w1', { mode: 'custom', pinned: ['a1', 'b1'], denied: ['c1'] })
    expect(pv.ok).toBe(true)
    expect(pv.preview?.pinnedCount).toBe(2)
    expect(pv.preview?.deniedCount).toBe(1)
    expect(pv.preview?.eligibleCount).toBe(3)
    expect(core.previewWorkspace('w9', {}).ok).toBe(false)

    // 配置热更新
    expect(core.patchConfig({ maxActiveTools: 0 }).ok).toBe(false)
    const patched = core.patchConfig({
      maxActiveTools: 50,
      workspace: { autoPull: { mode: 'off' } },
    })
    expect(patched.ok).toBe(true)
    expect(core.config().maxActiveTools).toBe(50)
    expect(core.status().gateway.configRevision).toBe(2)
    expect(core.status().gateway.workspaces?.configured).toBe(0)
    core.onConfigApplied()
    expect(core.sessionState('S1')!.needBaseResolve).toBe(true)

    // 会话 LRU 淘汰
    const core2 = makeCore({ maxSessions: 8 })
    await core2.init()
    // 注入 8 个会话后第 9 个触发淘汰（maxSessions 校验下限 8）
    for (let i = 0; i < 8; i++) core2.sessions.ensure(`x${i}`)
    core2.sessions.ensure('x8')
    expect(core2.sessions.size()).toBe(8)
    expect(core2.sessions.get('x0')).toBeUndefined()
    expect(core2.status().sessions).toHaveLength(8)

    // observe-only 模式：不调用 restrict，不阻断隐藏调用
    const core3 = makeCore({ mode: 'observe-only' }, { ...CAPS, restrict: false })
    await core3.init()
    const ob = makeAgent('O1', 'C:\\W\\Two')
    await core3.onPreStep(ob, { messages: [], stepKey: 'o1' })
    expect(ob.log.deny).toHaveLength(0)
    expect(core3.sessionState('O1')!.adapterMode).toBe('observe-only')
    // guard 仍注册但 observe-only 放行
    expect(ob.log.guards[0]!({ name: 'd1', agent: ob })).toBeUndefined()

    // 缺 restrict 能力 → 降级 observe-only + 审计
    const core4 = makeCore({}, { ...CAPS, restrict: false })
    await core4.init()
    const dg = makeAgent('D1', 'C:\\W\\Three')
    await core4.onPreStep(dg, { messages: [], stepKey: 'd1' })
    expect(core4.sessionState('D1')!.adapterMode).toBe('observe-only')
    expect(core4.auditLog.list(50, 'adapter_degraded')).toHaveLength(1)

    // toolsSource 抛错 → 保留旧快照
    const core5 = new GatewayCore({
      config: { workspace: { autoPull: { mode: 'off' } } },
      env: { DSH_HOME: mkdtempSync(join(tmpdir(), 'tg-core-')) } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => {
        throw new Error('boom')
      },
    })
    const snap = core5.refreshPoolFromTools()
    expect(snap.all).toHaveLength(0)
    expect(core5.metrics.counter('pool_rebuild_failed_total')).toBe(1)

    // 非法配置在构造时记录审计
    const core6 = makeCore({ foo: 1 })
    expect(core6.auditLog.list(10, 'config_invalid').length).toBeGreaterThan(0)

    // 事件解析与消息提取辅助
    expect(agentKeyOf({ sessionId: 'x' })).toBe('x')
    expect(agentKeyOf({ session: { id: 'y' } })).toBe('y')
    expect(agentKeyOf({ id: 'z' })).toBe('z')
    expect(agentKeyOf({})).toBe('unknown')
    expect(
      extractMessageText([
        { content: 'hi' },
        'yo',
        { content: [{ type: 'text', text: 'block' }, { type: 'tool' }] },
      ]).texts,
    ).toEqual(['hi', 'yo', 'block'])
    expect(extractMessageText('plain').texts).toEqual(['plain'])
    expect(extractMessageText([{ value: 'v' }]).texts).toEqual(['v'])
    expect(extractMessageText([{ content: [{ text: 't' }] }]).texts).toEqual(['t'])
    expect(extractMessageText([{ content: [1] }, { x: 1 }]).texts).toEqual([])
    expect(extractMessageText(Array.from({ length: 6 }, (_, i) => `m${i}`)).truncated).toBe(true)
    expect(extractMessageText(null).texts).toEqual([])
    expect(extractMessageText([null, 3]).texts).toEqual([])
    expect(
      extractMessageText([{ content: [{ type: 'text', text: 'x'.repeat(5000) }] }]).texts[0]!
        .length,
    ).toBe(4000)
    expect(extractMessageText('')).toEqual({ texts: [], truncated: false })
    expect(extractMessageText([{}]).texts).toEqual([])
    expect(extractMessageText([{ content: [{ type: 'text' }] }]).texts).toEqual([])
    expect(extractMessageText([{ content: [1, 'a'] }]).texts).toEqual(['a'])
    expect(
      extractMessageText([{ content: [{ type: 'text', text: 'z' }] }, {}, { content: 's' }]).texts,
    ).toEqual(['z', 's'])
    expect(
      extractMessageText([
        { content: 'a' },
        { content: 'b' },
        { content: 'c' },
        { content: 'd' },
        { content: 'e' },
      ]).truncated,
    ).toBe(true)
    // 保留：onAgentCreated 提前挂载 hook
    const pre = makeAgent('P1', 'C:\\W\\Four')
    core.onAgentCreated(pre)
    expect(core.sessions.get('P1')).toBeDefined()
  })
})
describe('workspace scope guards', () => {
  it('rejects manual unlock/deny outside scope with GW-E-308', async () => {
    const core = makeCore({ workspace: { autoPull: { mode: 'off' } } })
    await core.init()
    const ag = makeAgent('S1', 'C:\\Scoped\\Proj')
    await core.onPreStep(ag, { messages: [], stepKey: 's1' })
    const idx = core.listWorkspaces()[0]!.index
    const put = await core.putWorkspace(
      idx,
      {
        mode: 'custom',
        pinned: ['a1'],
        scope: { restrict: true, allowPlugins: ['pa'], allowTools: [], allowTags: [] },
      },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    const ag2 = makeAgent('S2', 'C:\\Scoped\\Proj')
    await core.onPreStep(ag2, { messages: [], stepKey: 's2' })
    expect([...core.sessionState('S2')!.activeSet]).toEqual(['a1'])
    expect(core.unlock('S2', 'c1')).toEqual({ ok: false, code: 'GW-E-308' })
    expect(core.deny('S2', 'c1').ok).toBe(true)
    expect(core.undeny('S2', 'c1').ok).toBe(true)
    expect(core.unlock('S2', 'a2')).toEqual({ ok: true, activeSetSize: 2 })
    expect(core.deny('S2', 'a2').ok).toBe(true)
    expect(core.undeny('S2', 'a2').ok).toBe(true)
    void core.dispose()
    expect(core.auditLog.list(50, 'gateway_disposed')).toHaveLength(1)
  })
})

describe('v1.8 hardening', () => {
  it('observes guidance, deferLoading and unreadable guidance without changing policy', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-core-'))
    tmpDirs.push(home)
    const defs: HostToolDef[] = [
      {
        name: 'g1',
        description: 'guided',
        parameters: {},
        guidance: 'always read before edit',
        deferLoading: true,
      },
      { name: 'g2', description: 'unreadable', parameters: {}, guidanceUnreadable: true },
    ]
    const core = new GatewayCore({
      config: { workspace: { autoPull: { mode: 'off' } } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => defs,
      now: () => 1,
    })
    core.refreshPoolFromTools()
    expect(core.metrics.counter('defer_loading_observed')).toBe(1)
    expect(core.metrics.counter('guidance_unmeasured_total')).toBe(1)
    expect(core.status().gateway.capabilities.deferLoading).toBe(true)
    const rec = core.pool.current().byName.get('g1')!
    expect(rec.guidance).toBe('always read before edit')
    expect(rec.deferLoading).toBe(true)
    const baseTokens = estimateToolTokens({ name: 'g1', description: 'guided', parameters: {} })
    expect(rec.tokens).toBeGreaterThan(baseTokens)
    core.refreshPoolFromTools()
    expect(core.metrics.counter('defer_loading_observed')).toBe(1)
    expect(core.metrics.counter('guidance_unmeasured_total')).toBe(1)
  })

  it('reconciles unmanaged active tools and returns UNMANAGED in deny mode', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-core-'))
    tmpDirs.push(home)
    const core = new GatewayCore({
      config: {
        baseTools: ['c2'],
        unmanagedPolicy: 'pass-through',
        workspace: { autoPull: { mode: 'off' } },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
    })
    core.refreshPoolFromTools()
    for (const m of MANIFESTS.filter((x) => x.tool.name !== 'c2')) core.declare(m as never)
    await core.init()
    const ag = makeAgent('U1', 'C:\\W\\U')
    await core.onPreStep(ag, { messages: [], stepKey: 'u1' })
    expect(core.sessionState('U1')!.activeSet.has('c2')).toBe(true)
    expect(core.patchConfig({ unmanagedPolicy: 'deny' }).ok).toBe(true)
    await core.onPreStep(ag, { messages: [], stepKey: 'u2' })
    expect(core.sessionState('U1')!.activeSet.has('c2')).toBe(false)
    expect(core.lastDecision('U1')!.reasons).toContainEqual({
      type: 'unmanaged_reconcile',
      tool: 'c2',
    })
    expect(core.metrics.counter('unmanaged_reconciled_total')).toBe(1)
    expect(denialOf(ag.log.guards[0]!({ name: 'c2', agent: ag }))?.reason).toContain('UNMANAGED')
    // 稳定后下一步不再抖动
    await core.onPreStep(ag, { messages: [], stepKey: 'u3' })
    expect(core.sessionState('U1')!.activeSet.has('c2')).toBe(false)
    expect(core.lastDecision('U1')!.changed).toBe(false)
  })

  it('keeps all pool tools without overflow under pass-through and blocks unmanaged under deny (v1.25)', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-core-'))
    tmpDirs.push(home)
    const core = new GatewayCore({
      config: {
        maxPoolTools: 2,
        mode: 'scope-restrict',
        unmanagedPolicy: 'pass-through',
        workspace: { autoPull: { mode: 'off' } },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
    })
    core.refreshPoolFromTools()
    expect(core.pool.current().overflowNames).toEqual([])
    expect(core.pool.current().all).toHaveLength(6)
    expect(core.pool.current().capacity).toBe(6)
    expect(core.pool.current().capacityExpanded).toBe(true)
    expect(core.status().pool.overflow).toBe(0)
    await core.init()
    const ag = makeAgent('O1', 'C:\\W\\O')
    await core.onPreStep(ag, { messages: [], stepKey: 'o1' })
    expect(ag.log.deny[0] ?? []).toEqual([])
    expect(ag.log.guards[0]!({ name: 'c1', agent: ag })).toBeUndefined()
    expect(core.patchConfig({ unmanagedPolicy: 'deny' }).ok).toBe(true)
    const ag2 = makeAgent('O2', 'C:\\W\\O')
    await core.onPreStep(ag2, { messages: [], stepKey: 'o2' })
    expect(ag2.log.deny[0]).toEqual(['a1', 'a2', 'b1', 'c1', 'c2', 'd1'])
  })

  it('syncs appliedNames after manual unlock', async () => {
    const core = makeCore({ workspace: { autoPull: { mode: 'off' } } })
    await core.init()
    const ag = makeAgent('M1', 'C:\\W\\M')
    await core.onPreStep(ag, { messages: [], stepKey: 'm1' })
    expect(core.sessionState('M1')!.appliedNames ?? []).not.toContain('c1')
    expect(core.unlock('M1', 'c1').ok).toBe(true)
    expect(core.sessionState('M1')!.appliedNames).toContain('c1')
    expect(core.sessionState('M1')!.appliedFingerprint).not.toBeNull()
  })
})

describe('v1.9 reliability & compatibility', () => {
  it('executes dispatch-proxy as scope-restrict via effectiveMode without reapplying every step', async () => {
    const core = makeCore({
      mode: 'dispatch-proxy',
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const st0 = core.status().gateway
    expect(st0.mode).toBe('dispatch-proxy')
    expect(st0.effectiveMode).toBe('scope-restrict')
    const ag = makeAgent('P1', 'C:\\W\\P')
    await core.onPreStep(ag, { messages: [], stepKey: 'p1' })
    expect(ag.log.deny).toHaveLength(1)
    expect(core.sessionState('P1')!.adapterMode).toBe('scope-restrict')
    await core.onPreStep(ag, { messages: [], stepKey: 'p2' })
    expect(ag.log.deny).toHaveLength(1)
    // 稳定步不重施；配置热更新后 onConfigApplied 主动重挂约束（restrictionActive 复位）
    expect(core.patchConfig({ mode: 'scope-restrict' }).ok).toBe(true)
    await core.onPreStep(ag, { messages: [], stepKey: 'p3' })
    expect(ag.log.deny).toHaveLength(2)
    await core.onPreStep(ag, { messages: [], stepKey: 'p4' })
    expect(ag.log.deny).toHaveLength(2)
    expect(core.status().gateway.effectiveMode).toBe('scope-restrict')
  })

  it('returns restart warnings when workspace.storeDir changes at runtime', async () => {
    const core = makeCore({ workspace: { autoPull: { mode: 'off' } } })
    await core.init()
    const res = core.patchConfig({ workspace: { storeDir: 'custom-store-v19' } })
    expect(res.ok).toBe(true)
    expect(res.warnings).toEqual(['WORKSPACE_STORE_DIR_RESTART_REQUIRED'])
    expect(core.auditLog.list(50, 'config_restart_required')).toHaveLength(1)
    const same = core.patchConfig({ workspace: { storeDir: 'custom-store-v19' } })
    expect(same.ok).toBe(true)
    expect(same.warnings).toBeUndefined()
    const rev = core.status().gateway.configRevision
    const viaUpdate = core.updateConfig(
      { workspace: { storeDir: 'custom-store-v19b' } },
      { ifMatch: rev },
    )
    expect(viaUpdate.ok).toBe(true)
    expect(viaUpdate.warnings).toEqual(['WORKSPACE_STORE_DIR_RESTART_REQUIRED'])
  })

  it('continues config revision from initialConfigRevision across configEditor hot reloads', () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-core-rev-'))
    tmpDirs.push(home)
    const next = new GatewayCore({
      config: { workspace: { autoPull: { mode: 'off' } } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
      initialConfigRevision: 4,
    })
    expect(next.configRevisionNumber()).toBe(4)
    const stale = next.updateConfig({ debounceMs: 150 }, { ifMatch: 3 })
    expect(stale.ok).toBe(false)
    expect(stale.code).toBe('GW-E-605')
    const ok = next.updateConfig({ debounceMs: 150 }, { ifMatch: 4 })
    expect(ok.ok).toBe(true)
    expect(ok.revision).toBe(5)

    const fallback = new GatewayCore({
      config: {},
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
      initialConfigRevision: Number.NaN,
    })
    expect(fallback.configRevisionNumber()).toBe(1)
  })

  it('stabilizes degraded apply failures and resumes cleanly after half-open probe recovery', async () => {
    let now = 1_700_000_000_000
    const home = mkdtempSync(join(tmpdir(), 'tg-core-deg-'))
    tmpDirs.push(home)
    const core = new GatewayCore({
      config: {
        admissionPolicy: 'legacy-cap',
        workspace: { autoPull: { mode: 'off' } },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
      now: () => now,
    })
    core.refreshPoolFromTools()
    for (const m of MANIFESTS) core.declare(m as never)
    await core.init()
    const ag = makeAgent('G1', 'C:\\W\\G')
    let failRestrict = false
    const baseRestrict = ag.ctx.tools.restrict!.bind(ag.ctx.tools)
    ag.ctx.tools.restrict = (filter) => {
      if (failRestrict) throw new Error('restrict failed')
      return baseRestrict(filter)
    }
    await core.onPreStep(ag, { messages: [], stepKey: 'g1' })
    const beforeAudit = core.auditLog.list(200, 'active_set_changed').length
    const beforeFpChanges = core.sessionState('G1')!.fingerprintChanges
    const fpBefore = core.sessionState('G1')!.appliedFingerprint
    expect(fpBefore).not.toBeNull()
    failRestrict = true
    await core.onPreStep(ag, { ...msg('使用 c1'), stepKey: 'g2' })
    expect(core.status().gateway.degraded).toBe(true)
    expect(core.auditLog.list(200, 'active_set_changed').length).toBe(beforeAudit + 1)
    expect(core.sessionState('G1')!.appliedFingerprint).toBe(fpBefore)
    expect(core.sessionState('G1')!.fingerprintChanges).toBe(beforeFpChanges)
    await core.onPreStep(ag, { messages: [], stepKey: 'g3' })
    await core.onPreStep(ag, { messages: [], stepKey: 'g4' })
    expect(core.auditLog.list(200, 'active_set_changed').length).toBe(beforeAudit + 1)
    expect(core.sessionState('G1')!.fingerprintChanges).toBe(beforeFpChanges)
    expect(core.sessionState('G1')!.cacheHitStreak).toBe(0)
    expect(core.sessionState('G1')!.activeSet.has('c1')).toBe(true)
    // 退避到期后探测恢复：提交新指纹，后续步恢复缓存命中
    failRestrict = false
    now += 10 * 60_000
    await core.onPreStep(ag, { messages: [], stepKey: 'g5' })
    expect(core.status().gateway.degraded).toBe(false)
    expect(core.sessionState('G1')!.appliedFingerprint).not.toBe(fpBefore)
    expect(core.sessionState('G1')!.appliedNames).toContain('c1')
    expect(core.sessionState('G1')!.adapterMode).toBe('scope-restrict')
    expect(core.auditLog.list(50, 'adapter_restored')).toHaveLength(1)
    await core.onPreStep(ag, { messages: [], stepKey: 'g6' })
    expect(core.sessionState('G1')!.cacheHitStreak).toBe(1)
  })

  it('reports SUSPENDED before UNMANAGED in hidden-call verdicts (03 §3.1)', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-core-ord-'))
    tmpDirs.push(home)
    const core = new GatewayCore({
      config: {
        baseTools: ['c2'],
        unmanagedPolicy: 'pass-through',
        workspace: { autoPull: { mode: 'off' } },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
    })
    core.refreshPoolFromTools()
    for (const m of MANIFESTS.filter((x) => x.tool.name !== 'c2')) core.declare(m as never)
    await core.init()
    const ag = makeAgent('H1', 'C:\\W\\H')
    await core.onPreStep(ag, { messages: [], stepKey: 'h1' })
    expect(core.sessionState('H1')!.activeSet.has('c2')).toBe(true)
    const stopAvail = core.reportAvailability({
      toolName: 'c2',
      available: false,
      reasonCode: 'SERVICE_DOWN',
      revision: 1,
      checkedAt: 't',
    })
    await core.onPreStep(ag, { messages: [], stepKey: 'h2' })
    expect(core.sessionState('H1')!.suspended.has('c2')).toBe(true)
    // 可用性回滚后、下一次 decide 重解析前 suspended 仍保留；此时 guard 判定应优先 SUSPENDED 而非 UNMANAGED
    stopAvail()
    expect(core.patchConfig({ unmanagedPolicy: 'deny' }).ok).toBe(true)
    expect(denialOf(ag.log.guards[0]!({ name: 'c2', agent: ag }))?.reason).toContain('SUSPENDED')
  })

  it('counts auto_pull_demoted_total when session evaluation idle-demotes auto pins', async () => {
    let now = 1_700_000_000_000
    const home = mkdtempSync(join(tmpdir(), 'tg-core-idle-'))
    tmpDirs.push(home)
    const core = new GatewayCore({
      config: {
        admissionPolicy: 'legacy-cap',
        mode: 'scope-restrict',
        workspace: {
          autoPull: { mode: 'auto', minCalls: 2, minSessions: 2, idleDemoteDays: 14 },
        },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
      now: () => now,
    })
    core.refreshPoolFromTools()
    for (const m of MANIFESTS) core.declare(m as never)
    await core.init()
    const first = makeAgent('A0', 'C:\\W\\Idle')
    await core.onPreStep(first, { messages: [], stepKey: 'a0-s1' })
    const idx = core.listWorkspaces()[0]!.index!
    const put = await core.putWorkspace(
      idx,
      { mode: 'custom', pinned: ['a1'], autoPull: { mode: 'auto' } },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    const s1 = makeAgent('A1', 'C:\\W\\Idle')
    await core.onPreStep(s1, { ...msg('使用 c1'), stepKey: 'a1-s1' })
    await s1.log.preExec[0]!({ name: 'c1', agent: s1 }, async () => ({ kind: 'allow' }))
    await core.onAgentDisposed(s1)
    const s2 = makeAgent('A2', 'C:\\W\\Idle')
    await core.onPreStep(s2, { ...msg('使用 c1'), stepKey: 'a2-s1' })
    await s2.log.preExec[0]!({ name: 'c1', agent: s2 }, async () => ({ kind: 'allow' }))
    await core.onAgentDisposed(s2)
    expect(core.getWorkspace(idx)!.tools.find((t) => t.name === 'c1')?.state).toBe('pinned')
    now += 15 * 86_400_000
    const s3 = makeAgent('A3', 'C:\\W\\Idle')
    await core.onPreStep(s3, { messages: [], stepKey: 'a3-s1' })
    await core.onAgentDisposed(s3)
    expect(core.metrics.counter('auto_pull_demoted_total')).toBe(1)
    expect(core.getWorkspace(idx)!.tools.find((t) => t.name === 'c1')?.state).not.toBe('pinned')
    expect(core.getWorkspace(idx)!.tools.find((t) => t.name === 'a1')?.state).toBe('pinned')
  })
})

describe('v1.10 reliability, host discovery and protocol hardening', () => {
  it('classifies registered but inactive managed tools as NOT_ACTIVE, enqueues feedback and clears it on deny', async () => {
    const core = makeCore({
      baseTools: [],
      allowEmptyBase: true,
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const ag = makeAgent('N1', 'C:\\W\\NotActive')
    await core.onPreStep(ag, { messages: [], stepKey: 'n1' })
    const guard = ag.log.guards[0]!
    const verdict = denialOf(guard({ name: 'a1', agent: ag }))
    expect(verdict?.reason).toContain('NOT_ACTIVE')
    expect(verdict?.info).toEqual({ name: 'GatewayHiddenToolError', code: 'NOT_ACTIVE' })
    expect(core.sessionState('N1')!.feedbackQueue).toContain('a1')
    expect(core.deny('N1', 'a1').ok).toBe(true)
    expect(core.sessionState('N1')!.feedbackQueue).not.toContain('a1')
    const deniedVerdict = denialOf(guard({ name: 'a1', agent: ag }))
    expect(deniedVerdict?.reason).toContain('USER_DENIED')
    // 未纳管工具在 pass-through 下放行，deny 策略下给出 UNMANAGED
    core.refreshPoolFromTools()
    const extraDef = [...DEFS, { name: 'u1', description: 'unmanaged tool', parameters: {} }]
    const home = mkdtempSync(join(tmpdir(), 'tg-core-pass-'))
    tmpDirs.push(home)
    const core2 = new GatewayCore({
      config: {
        baseTools: [],
        allowEmptyBase: true,
        unmanagedPolicy: 'pass-through',
        workspace: { autoPull: { mode: 'off' } },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => extraDef,
    })
    core2.refreshPoolFromTools()
    for (const m of MANIFESTS) core2.declare(m as never)
    await core2.init()
    const ag2 = makeAgent('N2', 'C:\\W\\Pass')
    await core2.onPreStep(ag2, { messages: [], stepKey: 'n2' })
    expect(ag2.log.guards[0]!({ name: 'u1', agent: ag2 })).toBeUndefined()
    expect(core2.patchConfig({ unmanagedPolicy: 'deny' }).ok).toBe(true)
    expect(denialOf(ag2.log.guards[0]!({ name: 'u1', agent: ag2 }))?.reason).toContain('UNMANAGED')
  })

  it('rejects undeny for workspace-denied tools and keeps non-denied undeny idempotent without audit', async () => {
    const core = makeCore({
      baseTools: ['a1'],
      allowEmptyBase: false,
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const ag = makeAgent('U1', 'C:\\W\\Undeny')
    await core.onPreStep(ag, { messages: [], stepKey: 'u1' })
    const idx = core.listWorkspaces()[0]!.index!
    const put = await core.putWorkspace(
      idx,
      { mode: 'custom', denied: ['c1'] },
      { ifMatch: core.getWorkspace(idx)!.revision },
    )
    expect(put.ok).toBe(true)
    await core.onPreStep(ag, { messages: [], stepKey: 'u2' })
    expect(core.undeny('U1', 'c1')).toMatchObject({ ok: false, code: 'GW-E-307' })
    expect(core.undeny('U1', 'c2').ok).toBe(true)
    expect(core.auditLog.list(100, 'manual_undeny')).toHaveLength(0)
    const entries = core.poolEntries('U1')
    expect(entries.find((e) => e.name === 'c1')).toMatchObject({
      state: 'denied',
      deniedBy: 'workspace',
    })
    expect(core.deny('U1', 'a1').ok).toBe(true)
    expect(core.poolEntries('U1').find((e) => e.name === 'a1')?.deniedBy).toBe('user')
  })

  it('uses workingDirectory.host(session).cwd and hostId for remote project discovery', async () => {
    const core = makeCore({
      baseTools: ['a1'],
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const ag = makeAgent('R1', 'C:\\Local\\Fallback')
    ;(ag.ctx as unknown as { get: (key: string, req: boolean) => unknown }).get = () => ({
      get: () => 'C:\\Local\\LocalOnly',
      host: () => ({ id: 'host-remote-1', cwd: '/remote/team/repo' }),
    })
    await core.onPreStep(ag, { messages: [], stepKey: 'r1' })
    const ws = core.listWorkspaces().find((w) => w.pathTail.includes('repo'))!
    expect(ws).toBeDefined()
    expect(ws.hostId).toBe('host-remote-1')
    expect(ws.pathTail).not.toContain('Fallback')
  })

  it('disposes idempotently, awaits quiescence and blocks late lifecycle calls', async () => {
    const core = makeCore({
      baseTools: ['a1'],
      allowEmptyBase: false,
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const ag = makeAgent('D1', 'C:\\W\\Dispose')
    await core.onPreStep(ag, { messages: [], stepKey: 'd1' })
    const deniesBefore = ag.log.deny.length
    await core.dispose()
    await core.dispose()
    expect(core.auditLog.list(50, 'gateway_disposed')).toHaveLength(1)
    expect(core.evaluate('D1')).toMatchObject({ ok: false, code: 'GW-E-504' })
    await core.onPreStep(ag, { ...msg('使用 c1'), stepKey: 'd2' })
    expect(ag.log.deny.length).toBe(deniesBefore)
    core.onAgentCreated(ag)
    expect(core.sessionState('D1')).toBeUndefined()
    await expect(core.onAgentDisposed(ag)).resolves.toBeUndefined()
    await core.ready()
  })

  it('does not bind local cwd when workingDirectory.host(session) lacks cwd (v1.11)', async () => {
    const core = makeCore({ baseTools: ['a1'], workspace: { autoPull: { mode: 'off' } } })
    await core.init()
    const ag = makeAgent('R2', 'C:\\Local\\Fallback')
    ;(ag.ctx as unknown as { get: (key: string, req: boolean) => unknown }).get = () => ({
      get: () => 'C:\\Local\\LocalOnly',
      host: () => ({ id: 'host-remote-2' }),
    })
    await core.onPreStep(ag, { messages: [], stepKey: 'r2' })
    expect(core.sessionState('R2')!.workspaceKey).toBeNull()
    expect(core.listWorkspaces()).toHaveLength(0)
  })

  it('preserves workspaceOverBudget across unrelated config updates and aligns status overBudget with PTC relax (v1.11)', async () => {
    const core = makeCore({
      maxActiveTools: 3,
      baseTools: ['a1'],
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const seedAgent = makeAgent('OB0', 'C:\\Proj\\OB')
    await core.onPreStep(seedAgent, { messages: [], stepKey: 'ob0' })
    const idx = core.listWorkspaces()[0]!.index
    const put = await core.putWorkspace(
      idx,
      { mode: 'custom', pinned: ['a1', 'b1', 'c1', 'c2'] },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    const ag = makeAgent('OB1', 'C:\\Proj\\OB')
    await core.onPreStep(ag, { messages: [], stepKey: 'ob1-relax', ptc: true })
    expect(core.sessionState('OB1')!.workspaceOverBudget).toBe(true)
    expect(core.sessionState('OB1')!.overBudget).toBe(false)
    expect(core.status('OB1').session?.overBudget).toBe(false)
    expect(core.patchConfig({ unlockCooldownSteps: 2 }).ok).toBe(true)
    expect(core.sessionState('OB1')!.workspaceOverBudget).toBe(true)
    await core.onPreStep(ag, { messages: [], stepKey: 'ob1-native', ptc: false })
    expect(core.sessionState('OB1')!.overBudget).toBe(true)
    expect(core.status('OB1').session?.overBudget).toBe(true)
  })

  it('retries workspace init after a transient failure and keeps readiness idempotent (v1.11)', async () => {
    const core = makeCore({ baseTools: ['a1'], workspace: { autoPull: { mode: 'off' } } })
    const orig = core.workspace.init.bind(core.workspace)
    const spy = vi
      .spyOn(core.workspace, 'init')
      .mockRejectedValueOnce(new Error('transient-init'))
      .mockImplementation(orig)
    await core.ready()
    expect(core.metrics.counter('workspace_init_failed_total')).toBe(1)
    await core.ready()
    expect(spy).toHaveBeenCalledTimes(2)
    expect(core.metrics.counter('workspace_init_failed_total')).toBe(1)
    await core.ready()
    expect(spy).toHaveBeenCalledTimes(2)
  })
})

describe('v1.12 workspace delete summary, session deny cap and overflow visibility', () => {
  it('returns a workspace summary after deleting the last configured workspace with no active sessions', async () => {
    const core = makeCore({
      baseTools: ['a1'],
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const ag = makeAgent('DS1', 'C:\\W\\DeleteSummary')
    await core.onPreStep(ag, { messages: [], stepKey: 'ds1' })
    const idx = core.listWorkspaces()[0]!.index
    const put = await core.putWorkspace(
      idx,
      { mode: 'custom', displayName: 'Keep', pinned: ['a1'] },
      { ifMatch: 0 },
    )
    expect(put.ok).toBe(true)
    await core.onAgentDisposed(ag)
    expect(core.listWorkspaces().find((w) => w.index === idx)).toMatchObject({
      configured: true,
      sessionCount: 0,
    })
    const del = await core.deleteWorkspace(idx, {
      ifMatch: core.getWorkspace(idx)!.revision,
    })
    expect(del.ok).toBe(true)
    expect(del.detail).toBeUndefined()
    expect(del.summary).toMatchObject({
      index: idx,
      displayName: 'Keep',
      configured: true,
      sessionCount: 0,
    })
    expect(core.listWorkspaces()).toHaveLength(0)
  })

  it('dynamically expands session deny limit beyond 64 regardless of workspace.maxDeniedTools (v1.25)', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-core-'))
    tmpDirs.push(home)
    const defs: HostToolDef[] = Array.from({ length: 66 }, (_, i) => ({
      name: `tool${i}`,
      description: `tool ${i}`,
      parameters: {},
    }))
    const core = new GatewayCore({
      config: {
        baseTools: ['tool0'],
        maxActiveTools: 10,
        workspace: { maxDeniedTools: 16, autoPull: { mode: 'off' } },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => defs,
      now: () => 1_700_000_000_000,
    })
    core.refreshPoolFromTools()
    await core.init()
    const ag = makeAgent('DL1', 'C:\\W\\DenyCap')
    await core.onPreStep(ag, { messages: [], stepKey: 'dl1' })
    for (let i = 0; i < 66; i += 1) {
      expect(core.deny('DL1', `tool${i}`).ok).toBe(true)
    }
    expect(core.sessionState('DL1')!.denied.size).toBe(66)
  })

  it('keeps tools active when maxPoolTools shrinks and never marks them overflow (v1.25)', async () => {
    const core = makeCore({
      unmanagedPolicy: 'deny',
      maxPoolTools: 3,
      maxActiveTools: 10,
      baseTools: ['a1', 'a2', 'b1'],
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const ag = makeAgent('OV1', 'C:\\W\\Overflow')
    await core.onPreStep(ag, { messages: [], stepKey: 'ov1' })
    expect(core.sessionState('OV1')!.activeSet.has('b1')).toBe(true)
    expect(core.patchConfig({ maxPoolTools: 2 }).ok).toBe(true)
    expect(core.status().pool.total).toBe(6)
    expect(core.status().pool.overflowNames).toEqual([])
    expect(core.status().pool.capacity).toBe(6)
    expect(core.deny('OV1', 'a2').ok).toBe(true)
    // 工具仍注册在池中：手动重施约束时不应把已注册且仍活跃的 b1 当作未注册工具隐藏
    expect(ag.log.deny.at(-1) ?? []).not.toContain('b1')
  })
})

describe('v1.13 deferred workspace relaxation, config hot-update safety, tool polling and session events', () => {
  it('defers scope/denied/pinned relaxation to next session while tightening applies immediately', async () => {
    const core = makeCore({
      baseTools: ['a1'],
      workspace: { autoPull: { mode: 'off' } },
    })
    await core.init()
    const seed = makeAgent('W0', 'C:\\W\\Defer')
    await core.onPreStep(seed, { messages: [], stepKey: 'w0' })
    const idx = core.listWorkspaces()[0]!.index
    const strict = await core.putWorkspace(
      idx,
      {
        mode: 'custom',
        scope: {
          restrict: true,
          allowPlugins: [],
          allowTools: ['a1', 'b1', 'c1', 'd1'],
          allowTags: [],
        },
        denied: ['d1'],
        pinned: ['a1'],
      },
      { ifMatch: 0 },
    )
    expect(strict.ok).toBe(true)

    const ag = makeAgent('W1', 'C:\\W\\Defer')
    await core.onPreStep(ag, { ...msg('使用 c1'), stepKey: 'w1-1' })
    expect([...core.sessionState('W1')!.activeSet].sort()).toEqual(['a1', 'c1'])
    expect(core.sessionView('W1')!.denied.has('d1')).toBe(true)
    const pre1 = ag.log.preExec.at(-1)!
    expect(await pre1({ name: 'd1', agent: ag }, async () => ({ kind: 'allow' }))).toMatchObject({
      kind: 'deny',
      info: { code: 'WORKSPACE_DENIED' },
    })
    expect(await pre1({ name: 'c2', agent: ag }, async () => ({ kind: 'allow' }))).toMatchObject({
      kind: 'deny',
      info: { code: 'WORKSPACE_SCOPE_BLOCKED' },
    })

    // 配置热更新（即使 workspace 配置变化）不得清空视图或解冻快照：下一步前仍保留权限判断
    expect(core.patchConfig({ workspace: { maxPinnedTools: 40 } }).ok).toBe(true)
    const preAfterCfg = ag.log.preExec.at(-1)!
    expect(
      await preAfterCfg({ name: 'd1', agent: ag }, async () => ({ kind: 'allow' })),
    ).toMatchObject({ kind: 'deny', info: { code: 'WORKSPACE_DENIED' } })

    // 放宽：解除禁止、扩大 scope、新增常驻 → 旧会话保持冻结，新会话生效
    const relaxed = await core.putWorkspace(
      idx,
      {
        scope: {
          restrict: true,
          allowPlugins: [],
          allowTools: ['a1', 'b1', 'c1', 'd1', 'c2'],
          allowTags: [],
        },
        denied: [],
        pinned: ['a1', 'b1'],
      },
      { ifMatch: strict.detail!.revision },
    )
    expect(relaxed.ok).toBe(true)
    await core.onPreStep(ag, { messages: [], stepKey: 'w1-2' })
    expect(core.sessionState('W1')!.pinnedSnapshot).toEqual(['a1'])
    expect(core.sessionState('W1')!.activeSet.has('b1')).toBe(false)
    expect(core.sessionView('W1')!.pinnedEff).toEqual(['a1'])
    expect(core.sessionView('W1')!.denied.has('d1')).toBe(true)
    expect(core.sessionView('W1')!.allowed.has('c2')).toBe(false)
    const pre2 = ag.log.preExec.at(-1)!
    expect(await pre2({ name: 'd1', agent: ag }, async () => ({ kind: 'allow' }))).toMatchObject({
      kind: 'deny',
      info: { code: 'WORKSPACE_DENIED' },
    })
    expect(await pre2({ name: 'c2', agent: ag }, async () => ({ kind: 'allow' }))).toMatchObject({
      kind: 'deny',
      info: { code: 'WORKSPACE_SCOPE_BLOCKED' },
    })

    const fresh = makeAgent('W2', 'C:\\W\\Defer')
    await core.onPreStep(fresh, { ...msg('使用 d1'), stepKey: 'w2-1' })
    expect(core.sessionState('W2')!.pinnedSnapshot).toEqual(['a1', 'b1'])
    expect(core.sessionState('W2')!.activeSet.has('b1')).toBe(true)
    expect(core.sessionState('W2')!.activeSet.has('d1')).toBe(true)

    // 收紧立即对旧会话生效（下一步对账，只减不增）
    const tightened = await core.putWorkspace(
      idx,
      { denied: ['a1'] },
      { ifMatch: relaxed.detail!.revision },
    )
    expect(tightened.ok).toBe(true)
    await core.onPreStep(ag, { messages: [], stepKey: 'w1-3' })
    expect(core.sessionView('W1')!.denied.has('a1')).toBe(true)
    expect(core.sessionState('W1')!.activeSet.has('a1')).toBe(false)

    // 恢复 inherit 时立即清空旧快照（即使 revision 恰好未变化也不得用旧 pinned 继续 seed）
    const inherit = await core.putWorkspace(
      idx,
      { mode: 'inherit' },
      { ifMatch: tightened.detail!.revision },
    )
    expect(inherit.ok).toBe(true)
    await core.onPreStep(ag, { messages: [], stepKey: 'w1-4' })
    expect(core.sessionView('W1')!.mode).toBe('inherit')
    expect(core.sessionState('W1')!.pinnedSnapshot).toEqual([])
  })

  it('polls host tools at 50ms cadence when tools/change is absent or unseen, and stops after event seen', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-core-'))
    tmpDirs.push(home)
    let now = 1_700_000_000_000
    let defs: HostToolDef[] = DEFS.map((d) => ({ ...d }))
    const core = new GatewayCore({
      config: { baseTools: ['a1'], workspace: { autoPull: { mode: 'off' } } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => defs,
      now: () => now,
    })
    core.refreshPoolFromTools()
    await core.init()
    const ag = makeAgent('P1', 'C:\\W\\Poll')
    await core.onPreStep(ag, { messages: [], stepKey: 'p1' })
    expect(core.metrics.counter('pool_poll_total')).toBe(0)
    await core.onPreStep(ag, { messages: [], stepKey: 'p2' })
    expect(core.metrics.counter('pool_poll_total')).toBe(1)

    defs = [...defs, { name: 'e1', description: 'echo', parameters: {} }]
    now += 10
    await core.onPreStep(ag, { messages: [], stepKey: 'p3' })
    expect(core.status().pool.total).toBe(6)
    now += 40
    await core.onPreStep(ag, { messages: [], stepKey: 'p4' })
    expect(core.status().pool.total).toBe(7)
    expect(core.metrics.counter('pool_poll_total')).toBe(2)

    const home2 = mkdtempSync(join(tmpdir(), 'tg-core-'))
    tmpDirs.push(home2)
    let now2 = 1_700_000_000_000
    let defs2: HostToolDef[] = DEFS.map((d) => ({ ...d }))
    const core2 = new GatewayCore({
      config: { baseTools: ['a1'], workspace: { autoPull: { mode: 'off' } } },
      env: { DSH_HOME: home2 } as NodeJS.ProcessEnv,
      capabilities: { ...CAPS, toolsChange: true },
      toolsSource: () => defs2,
      now: () => now2,
    })
    core2.refreshPoolFromTools()
    await core2.init()
    const ag2 = makeAgent('P2', 'C:\\W\\Poll')
    await core2.onPreStep(ag2, { messages: [], stepKey: 'p1' })
    core2.noteToolsChange()
    defs2 = [...defs2, { name: 'e1', description: 'echo', parameters: {} }]
    now2 += 1000
    await core2.onPreStep(ag2, { messages: [], stepKey: 'p2' })
    expect(core2.status().pool.total).toBe(6)
    expect(core2.metrics.counter('pool_poll_total')).toBe(0)
  })

  it('tracks session/event workspace-root/change and consumes the refresh hint on next pre-step', async () => {
    const core = makeCore({ baseTools: ['a1'], workspace: { autoPull: { mode: 'off' } } })
    await core.init()
    const ag = makeAgent('E1', 'C:\\W\\One')
    await core.onPreStep(ag, { messages: [], stepKey: 'e1' })
    core.onSessionEvent({ id: 'E1' }, { type: 'agent/other', data: {} })
    expect(core.metrics.counter('workspace_root_change_events_total')).toBe(0)
    core.onSessionEvent(
      { id: 'E1' },
      { type: 'workspace-root/change', data: { cwd: 'C:\\W\\One' } },
    )
    expect(core.metrics.counter('workspace_root_change_events_total')).toBe(1)
    core.onSessionEvent(
      { id: 'unknown' },
      { type: 'workspace-root/change', data: { cwd: 'C:\\W\\Two' } },
    )
    expect(core.metrics.counter('workspace_root_change_unmatched_total')).toBe(1)
    await core.onPreStep(ag, { messages: [], stepKey: 'e2' })
    expect(core.metrics.counter('workspace_root_change_refreshed_total')).toBe(1)
  })
})
