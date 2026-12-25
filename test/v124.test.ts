import { afterEach, describe, expect, it } from 'vitest'

import { DEFAULT_CONFIG, isOpenAdmission, normalizeConfig } from '../src/config.js'
import { PoolRegistry, type HostToolDef } from '../src/pool/pool.js'
import { resolveBase } from '../src/policy/base.js'
import { decideStep } from '../src/policy/decide.js'
import { createSessionState } from '../src/session/session.js'

import type { StepContext } from '../src/model/types.js'

import { makeAgent, DEFS, ALL_NAMES, setup, msg, cleanupTmpDirs } from './helpers/v124-fixture.js'

afterEach(cleanupTmpDirs)

describe('v1.24 config and official core base', () => {
  it('defaults to open admission and accepts explicit legacy-cap only as enum', () => {
    expect(DEFAULT_CONFIG.admissionPolicy).toBe('open')
    expect(isOpenAdmission(DEFAULT_CONFIG)).toBe(true)
    expect(isOpenAdmission({ admissionPolicy: 'legacy-cap' })).toBe(false)
    const legacy = normalizeConfig({ admissionPolicy: 'legacy-cap' })
    expect(legacy.errors).toEqual([])
    expect(legacy.config.admissionPolicy).toBe('legacy-cap')
    const missing = normalizeConfig({})
    expect(missing.config.admissionPolicy).toBe('open')
    const invalid = normalizeConfig({ admissionPolicy: 'unlimited' })
    expect(invalid.errors.some((e) => e.includes('admissionPolicy'))).toBe(true)
  })

  it('selects only official read-only core roles without a static tool-name list', () => {
    const cfg = normalizeConfig({ workspace: { enabled: false } }).config
    const pool = new PoolRegistry(cfg, { now: () => 1_700_000_000_000 })
    pool.rebuild(DEFS)
    pool.setInternalTools(['gateway_tools'])
    const base = resolveBase(pool.current(), cfg, { universe: new Set(ALL_NAMES) })
    expect(base.baseSet[0]).toBe('gateway_tools')
    expect(base.baseSet).toContain('readFile')
    expect(base.baseSet).toContain('readImage')
    expect(base.baseSet).toContain('glob')
    expect(base.baseSet).toContain('grep')
    expect(base.baseSet).not.toContain('readMore')
    expect(base.baseSet).not.toContain('dsh_kb_read')
    expect(base.baseSet).not.toContain('env_get')
    expect(base.baseSet).not.toContain('write')
    expect(base.baseSet).not.toContain('pwsh')
    expect(base.baseSet.length).toBeLessThanOrEqual(5)
  })
})

describe('v1.24 open admission runtime (T-1..T-10)', () => {
  it('T-1/T-2: cordis 310 tools with long text never auto-injects keyword tools and activates all needed tools', async () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    const longText =
      '请检查 github 仓库、知识库、git、测试、发布流程并优化项目。' +
      '补充长任务上下文。'.repeat(160)
    await core.onPreStep(agent, msg(longText, 's1'))
    const s = core.status('A').session!
    expect(s.admissionPolicy).toBe('open')
    expect(s.budgetTools).toBe(0)
    expect(s.budgetTokens).toBe(0)
    expect(s.budgetEnforced).toBe(false)
    expect(s.baseSet).toEqual(['gateway_tools', 'readFile', 'readImage', 'glob', 'grep'])
    expect(s.baseSet.length).toBeLessThanOrEqual(5)
    for (const name of [
      'mcp__github__get_tag',
      'dsh_kb_search',
      'dsh_kb_read',
      'gitkb_search',
      'env_get',
      'runtime_info',
      'pwsh',
      'write',
      'edit',
    ])
      expect(s.activeSet).not.toContain(name)

    const needed = ['pwsh', 'write', 'edit', 'apply_patch', 'subagent', 'workflow']
    const res = core.handleGatewayTools('A', { action: 'activate', tools: needed })
    for (const r of res.results ?? []) expect(r.ok, `${r.name}:${r.code}`).toBe(true)
    const after = core.status('A').session!
    for (const n of needed) expect(after.activeSet).toContain(n)
    expect(after.overBudget).toBe(false)
    expect(after.modelVisibleCount ?? 0).toBeGreaterThanOrEqual(after.activeSet.length)
  })

  it('T-3: keeps activating beyond 20 active tools without capacity or token blocks', async () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    const names = Array.from({ length: 30 }, (_, i) => `plugin_tool_${i}`)
    const res = core.handleGatewayTools('A', { action: 'activate', tools: names })
    expect(res.results?.every((r) => r.ok)).toBe(true)
    const s = core.status('A').session!
    expect(s.activeSet.length).toBeGreaterThanOrEqual(31)
    expect(core.status('A').sessions[0]?.activeCount ?? 0).toBeGreaterThanOrEqual(31)
    expect(s.overBudget).toBe(false)
    expect(s.activationSources?.manual).toBe(30)
    expect(res.results?.some((r) => r.code === 'BLOCKED_BY_MAX_ACTIVE')).toBe(false)
    expect(res.results?.some((r) => r.code === 'BLOCKED_BY_TOKEN_BUDGET')).toBe(false)
  })

  it('T-4: hidden call feedback admits exactly the blocked tools next step and not plugin siblings', async () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    expect(agent.guards.length).toBeGreaterThan(0)
    const guard = agent.guards.at(-1)!
    for (const name of ['pwsh', 'write', 'edit']) {
      const denial = guard({ name, agent }) as
        | { reason?: string; info?: { code?: string } }
        | undefined
      expect(denial?.info?.code).toBe('NOT_ACTIVE')
    }
    await core.onPreStep(agent, msg('继续', 's2'))
    const s = core.status('A').session!
    for (const name of ['pwsh', 'write', 'edit']) expect(s.activeSet).toContain(name)
    expect(s.activeSet).not.toContain('writeSibling')
    expect(s.activeSet).not.toContain('apply_patch')
    expect(s.activationSources?.feedback).toBe(3)
  })

  it('deactivate releases slots and prevents automatic refill until explicit activate', async () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    core.handleGatewayTools('A', { action: 'activate', tools: ['write'] })
    const off = core.handleGatewayTools('A', { action: 'deactivate', tools: ['write'] })
    expect(off.results?.[0]).toEqual({ name: 'write', ok: true, code: 'DEACTIVATED' })
    expect(core.status('A').session!.activeSet).not.toContain('write')
    const again = core.handleGatewayTools('A', { action: 'deactivate', tools: ['write'] })
    expect(again.results?.[0]).toEqual({ name: 'write', ok: true, code: 'ALREADY_INACTIVE' })
    const internal = core.handleGatewayTools('A', {
      action: 'deactivate',
      tools: ['gateway_tools'],
    })
    expect(internal.results?.[0]?.code).toBe('INTERNAL_PROTECTED')
    const unknown = core.handleGatewayTools('A', { action: 'deactivate', tools: ['ghost'] })
    expect(unknown.results?.[0]?.code).toBe('NOT_REGISTERED')
    await core.onPreStep(agent, msg('需要写文件', 's2'))
    expect(core.status('A').session!.activeSet).not.toContain('write')
    const on = core.handleGatewayTools('A', { action: 'activate', tools: ['write'] })
    expect(on.results?.[0]).toEqual({ name: 'write', ok: true, code: 'ACTIVATED' })
    expect(core.status('A').session!.activeSet).toContain('write')
    expect(core.auditEvents(50, 'discovery_deactivate').length).toBeGreaterThan(0)
  })

  it('T-5: host-exempt own/include tool is allowed and respects user deny instead of PRESET_SCOPE_BLOCKED', async () => {
    const { core, agent } = setup({ unmanagedPolicy: 'progressive' })
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    // 模拟 DSH own/include：宿主在 restrict 后仍把该工具广告给模型。
    agent.setVisible([...agent.visible(), 'cua_run_code'])
    const guard = agent.guards.at(-1)!
    expect(guard({ name: 'cua_run_code', agent })).toBeUndefined()
    const s = core.status('A').session!
    expect(s.hostExemptVisibleNames).toContain('cua_run_code')
    expect(s.hostExemptVisibleCount).toBeGreaterThanOrEqual(1)
    core.deny('A', 'cua_run_code')
    const denied = guard({ name: 'cua_run_code', agent }) as
      | { info?: { code?: string } }
      | undefined
    expect(denied?.info?.code).toBe('USER_DENIED')
  })

  it('T-6: primes the restriction before the first step and on host tool changes to prevent full-tool leakage', async () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    // 未调用 onPreStep 前收到 tools/changed：应提前施加最小可见集。
    core.onHostToolsChanged()
    const visible = agent.visible()
    expect(visible.length).toBeLessThan(ALL_NAMES.length)
    expect(
      visible.every(
        (n) => n === 'gateway_tools' || ['readFile', 'readImage', 'glob', 'grep'].includes(n),
      ),
    ).toBe(true)
    expect(agent.deny.length).toBeGreaterThan(0)
    // 重新模拟恢复会话：agent 初始全量可见，首步前应被收窄。
    const restored = makeAgent('B', ALL_NAMES)
    core.onAgentCreated(restored)
    await core.onPreStep(restored, msg('', 'b1'))
    expect(restored.visible().length).toBeLessThanOrEqual(5)
  })

  it('T-7: preserves denial, scope and registration priority in open admission', async () => {
    const { core, agent } = setup({}, { visible: [] })
    core.setHostPresetTools({ cordis: ['gateway_tools', 'readFile', 'write', 'pwsh'] }, [])
    agent.setVisible(['gateway_tools', 'readFile', 'write', 'pwsh'])
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('', 's1'))
    core.deny('A', 'write')
    const denied = core.handleGatewayTools('A', { action: 'activate', tools: ['write'] })
    expect(denied.results?.[0]).toEqual({ name: 'write', ok: false, code: 'USER_DENIED' })
    const outScope = core.handleGatewayTools('A', { action: 'activate', tools: ['subagent'] })
    expect(outScope.results?.[0]).toEqual({
      name: 'subagent',
      ok: false,
      code: 'PRESET_SCOPE_BLOCKED',
    })
    const ghost = core.handleGatewayTools('A', { action: 'activate', tools: ['ghost'] })
    expect(ghost.results?.[0]).toEqual({ name: 'ghost', ok: false, code: 'NOT_REGISTERED' })
    // 拒绝可恢复：undeny 后仍可在开放准入下激活。
    core.undeny('A', 'write')
    const ok = core.handleGatewayTools('A', { action: 'activate', tools: ['write'] })
    expect(ok.results?.[0]).toEqual({ name: 'write', ok: true, code: 'ACTIVATED' })
  })

  it('T-8: preset regression — minimal injects only in-scope tools and chat injects none, ptc bypass stays intact', async () => {
    const minimal = setup(
      {},
      {
        presetId: 'minimal',
        presetTools: { minimal: ['gateway_tools', 'pwsh', 'readImage'] },
        visible: ['gateway_tools', 'pwsh', 'readImage'],
      },
    )
    minimal.core.onAgentCreated(minimal.agent)
    await minimal.core.onPreStep(minimal.agent, msg('', 'm1'))
    const ms = minimal.core.status('A').session!
    // v1.29：预设官方工具集（pwsh/readImage）作为最小常驻集完整加载，pwsh 不再 NOT_ACTIVE
    expect(ms.baseSet).toEqual(['gateway_tools', 'pwsh', 'readImage'])
    expect(ms.activeSet).toContain('readImage')
    expect(ms.activeSet).toContain('pwsh')
    expect(ms.presetToolsetCount).toBe(2)
    expect(ms.presetToolsetApplied).toBe(true)
    expect(ms.presetToolsetBaseCount).toBe(2)
    const pact = minimal.core.handleGatewayTools('A', { action: 'activate', tools: ['pwsh'] })
    expect(pact.results?.[0]?.code).toBe('ALREADY_ACTIVE')
    const guard = minimal.agent.guards.at(-1)!
    expect(guard({ name: 'pwsh', agent: minimal.agent })).toBeUndefined()

    const chat = setup(
      {},
      {
        presetId: 'chat',
        presetTools: { chat: ['gateway_tools'] },
        visible: ['gateway_tools'],
      },
    )
    chat.core.onAgentCreated(chat.agent)
    await chat.core.onPreStep(chat.agent, msg('', 'c1'))
    expect(chat.core.status('A').session!.baseSet).toEqual(['gateway_tools'])

    const ptc = setup(
      {},
      {
        presetId: 'ptc',
        presetTools: { ptc: ['gateway_tools', 'run_code'] },
        visible: ['gateway_tools', 'run_code'],
        defs: [...DEFS, { name: 'run_code', description: 'PTC run code', parameters: {} }],
      },
    )
    ptc.core.onAgentCreated(ptc.agent)
    await ptc.core.onPreStep(ptc.agent, msg('', 'p1'))
    const ps = ptc.core.status('A').session!
    expect(ps.ptcBypass).toBe(true)
    expect(ps.baseSet).toEqual([])
    expect(ps.budgetEnforced).toBe(false)
  })

  it('T-9: 500-tool pool and 100+ active tools stay within latency budget and keep accurate counts', async () => {
    const defs: HostToolDef[] = [
      ...DEFS,
      ...Array.from({ length: 190 }, (_, i) => ({
        name: `bulk_tool_${i}`,
        description: `Bulk tool ${i}`,
        parameters: {},
        tags: ['generic'],
        pluginId: `bulk-${i % 5}`,
      })),
    ]
    const { core, agent } = setup({}, { defs, visible: defs.map((d) => d.name) })
    core.setHostPresetTools({ cordis: ['readFile', 'readImage', 'glob', 'grep'] }, [])
    core.onAgentCreated(agent)
    const t0 = performance.now()
    await core.onPreStep(agent, msg('', 's1'))
    const activateNames = defs
      .filter((d) => d.name.startsWith('bulk_tool_'))
      .slice(0, 120)
      .map((d) => d.name)
    const res = core.handleGatewayTools('A', { action: 'activate', tools: activateNames })
    const elapsed = performance.now() - t0
    expect(res.results?.every((r) => r.ok)).toBe(true)
    expect(core.status('A').session!.activeSet.length).toBeGreaterThanOrEqual(125)
    expect(elapsed).toBeLessThan(3000)
    const page = core.poolEntries('A')
    expect(page.length).toBeGreaterThan(0)
  })

  it('T-10: repeated steps without new demand keep active set order and fingerprint stable', async () => {
    const { core, agent } = setup()
    core.onAgentCreated(agent)
    await core.onPreStep(agent, msg('任务一 使用 github 仓库与知识库', 's1'))
    const first = core.status('A').session!
    const fp = first.fingerprint
    const active = [...first.activeSet]
    await core.onPreStep(agent, msg('任务二 继续读取文件', 's2'))
    expect(core.status('A').session!.fingerprint).toBe(fp)
    await core.onPreStep(agent, msg('任务三 继续读取文件', 's3'))
    const third = core.status('A').session!
    expect(third.fingerprint).toBe(fp)
    expect([...third.activeSet]).toEqual(active)
    expect(third.cacheHitStreak).toBeGreaterThanOrEqual(2)
    expect(core.metrics.snapshot()['fingerprint_cache_hit_total'] ?? 0).toBeGreaterThan(0)
  })
})

describe('v1.24 policy unit invariants', () => {
  it('open decide never writes keyword candidates to activeSet and ignores legacy promoted tools', () => {
    const cfg = normalizeConfig({ workspace: { enabled: false } }).config
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild(DEFS)
    pool.setInternalTools(['gateway_tools'])
    const state = createSessionState('A', 1000)
    state.baseSet = ['gateway_tools', 'readFile']
    state.activeSet = new Set(['gateway_tools', 'readFile'])
    state.promotedTools = new Set(['dsh_kb_search'])
    const ctx: StepContext = {
      stepKey: 's1',
      messages: ['请检查 github 仓库、知识库、git、测试、发布'],
      workspaceFacts: [],
      now: 1000,
      ptc: false,
    }
    const decision = decideStep({
      state,
      pool: pool.current(),
      texts: ['请检查 github 仓库、知识库、git、测试、发布'],
      cfg,
      ctx,
    })
    expect(decision.nextState.activeSet?.has('dsh_kb_search')).toBe(false)
    expect(decision.nextState.activeSet?.has('mcp__github__get_tag')).toBe(false)
    expect(decision.candidates.length).toBeGreaterThan(0)
    expect(decision.reasons.some((r) => r.type === 'auto_unlock')).toBe(false)
    expect(decision.nextState.effectiveToolBudget).toBe(0)
    expect(decision.nextState.effectiveTokenBudget).toBe(0)
    expect(decision.nextState.overBudget).toBe(false)
    expect(decision.nextState.deactivated).toBeUndefined()
  })

  it('explicit legacy-cap keeps the old cap behavior for compatibility', () => {
    const cfg = normalizeConfig({
      admissionPolicy: 'legacy-cap',
      workspace: { enabled: false },
      dynamicBudgetEnabled: false,
      maxActiveTools: 4,
      maxActiveTokens: 50000,
    }).config
    expect(isOpenAdmission(cfg)).toBe(false)
    const pool = new PoolRegistry(cfg, { now: () => 1000 })
    pool.rebuild(DEFS)
    pool.setInternalTools(['gateway_tools'])
    const state = createSessionState('A', 1000)
    state.baseSet = ['gateway_tools', 'readFile']
    state.activeSet = new Set(['gateway_tools', 'readFile', 'write', 'pwsh'])
    const ctx: StepContext = {
      stepKey: 's1',
      messages: [],
      workspaceFacts: [],
      now: 1000,
      ptc: false,
    }
    const decision = decideStep({ state, pool: pool.current(), texts: [], cfg, ctx })
    expect(decision.nextState.effectiveToolBudget).toBe(4)
  })
})
