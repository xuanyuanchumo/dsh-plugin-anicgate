import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore, extractMessageText, agentKeyOf } from '../src/gateway/core.js'

import { CAPS, denialOf, makeCore, makeAgent, msg, cleanupTmpDirs } from './helpers/core-fixture.js'

afterEach(cleanupTmpDirs)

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
    expect(status.gateway.version).toBe('1.37.0')
    expect(status.gateway.apiVersion).toBe('1.37.0')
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
