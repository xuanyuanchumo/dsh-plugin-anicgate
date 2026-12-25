import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore } from '../src/gateway/core.js'

import type { HostToolDef } from '../src/pool/pool.js'
import { estimateToolTokens } from '../src/cache/fingerprint.js'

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
