import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore } from '../src/gateway/core.js'

import type { HostToolDef } from '../src/pool/pool.js'

import {
  CAPS,
  DEFS,
  MANIFESTS,
  denialOf,
  tmpDirs,
  makeCore,
  makeAgent,
  msg,
  cleanupTmpDirs,
} from './helpers/core-fixture.js'

afterEach(cleanupTmpDirs)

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
