import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'
import type { HostToolDef } from '../src/pool/pool.js'
import { CONFIG_LIMITS } from '../src/shared/limits.js'
import { normalizeConfig } from '../src/config.js'
import { StateStore } from '../src/storage/state-store.js'
import { API } from '../src/client/api.js'

const CAPS: HostCapabilities = {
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

const DEFS: HostToolDef[] = [
  { name: 'gateway_tools', description: 'Discover and activate host tools.', parameters: {} },
  { name: 'readFile', description: 'Read a text file from the workspace', parameters: {} },
  { name: 'webSearch', description: 'Search the web for pages', parameters: {} },
]

const tmpDirs: string[] = []
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeAgent(id: string): AgentLike {
  const tools: ToolsScopeFace = {
    restrict: () => () => {},
    guard: () => () => {},
    on: () => () => {},
    getAll: () => [],
    register: () => () => {},
  }
  return {
    sessionId: id,
    session: { id, header: { cwd: 'C:\\Proj\\V128' } },
    ctx: { tools },
  }
}

async function waitFor(pred: () => boolean, timeoutMs = 1500): Promise<boolean> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (pred()) return true
    await new Promise((r) => setTimeout(r, 15))
  }
  return pred()
}

function makeCore(home: string, config: Record<string, unknown>): GatewayCore {
  return new GatewayCore({
    config: { workspace: { autoPull: { mode: 'off' } }, ...config },
    env: { DSH_HOME: home } as NodeJS.ProcessEnv,
    stateDir: join(home, 'tool-gateway'),
    capabilities: CAPS,
    toolsSource: () => DEFS,
    now: () => 90_000,
  })
}

describe('v1.28 persistence limits SSOT', () => {
  it('validates persistence ranges from CONFIG_LIMITS.persistence', () => {
    const p = CONFIG_LIMITS.persistence
    expect(p.sessionTtlHours).toEqual({ min: 1, max: 720 })
    expect(p.maxSessionSnapshots).toEqual({ min: 16, max: 4096 })
    expect(p.flushDebounceMs).toEqual({ min: 50, max: 5000 })

    const bad = normalizeConfig({
      persistence: { sessionTtlHours: 0, maxSessionSnapshots: 1, flushDebounceMs: 10 },
    })
    expect(bad.ok).toBe(false)
    for (const field of [
      'config.persistence.sessionTtlHours',
      'config.persistence.maxSessionSnapshots',
      'config.persistence.flushDebounceMs',
    ]) {
      expect(bad.errors.some((e) => e.startsWith(field))).toBe(true)
    }

    const good = normalizeConfig({
      persistence: {
        enabled: true,
        sessionTtlHours: p.sessionTtlHours.max,
        maxSessionSnapshots: p.maxSessionSnapshots.min,
        flushDebounceMs: p.flushDebounceMs.max,
      },
    })
    expect(good.ok).toBe(true)
    expect(good.config.persistence.sessionTtlHours).toBe(720)
    expect(good.config.persistence.maxSessionSnapshots).toBe(16)
    expect(good.config.persistence.flushDebounceMs).toBe(5000)
  })
})

describe('v1.28 persistence lifecycle hot toggle', () => {
  it('hot-enables persistence at runtime: loads disk state, keeps live sessions, and persists on dispose', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v128-hot-'))
    tmpDirs.push(home)
    const core = makeCore(home, { persistence: { enabled: false } })
    core.refreshPoolFromTools()
    await core.ready()

    // 禁用态：configured=true 但 loaded=false（不再假报已加载）
    let st = core.status().gateway.persistence
    expect(st?.configured).toBe(true)
    expect(st?.enabled).toBe(false)
    expect(st?.loaded).toBe(false)

    await core.onPreStep(makeAgent('H1'), { messages: [], stepKey: 'h1' })
    expect(core.unlock('H1', 'webSearch').ok).toBe(true)

    // 运行期热启用：必须真正加载并开始落盘
    const patched = core.patchConfig({ persistence: { enabled: true } })
    expect(patched.ok).toBe(true)
    await core.ready()
    st = core.status().gateway.persistence
    expect(st?.enabled).toBe(true)
    expect(st?.loaded).toBe(true)

    // 活跃会话以内存实时状态为准，不被磁盘旧快照回盖
    await core.onPreStep(makeAgent('H1'), { messages: [], stepKey: 'h2' })
    const live = core.sessionState('H1')!
    expect(live.steps).toBe(2)
    expect(live.activeSet.has('webSearch')).toBe(true)

    await core.dispose()
    const stateFile = join(home, 'tool-gateway', 'gateway-state.json')
    expect(existsSync(stateFile)).toBe(true)
    expect(readFileSync(stateFile, 'utf8')).toContain('H1')

    // 重启后恢复快照
    const core2 = makeCore(home, {})
    core2.refreshPoolFromTools()
    await core2.ready()
    const st2 = core2.status().gateway.persistence
    expect(st2?.loaded).toBe(true)
    expect(st2?.snapshots).toBeGreaterThanOrEqual(1)
    await core2.onPreStep(makeAgent('H1'), { messages: [], stepKey: 'h3' })
    expect(core2.sessionState('H1')!.activeSet.has('webSearch')).toBe(true)
    await core2.dispose()
  })

  it('does not let a stale disk snapshot overwrite a live session when enabling persistence mid-run', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v128-live-'))
    tmpDirs.push(home)

    // 第一轮（启用）：写入包含 webSearch 解锁的快照
    const seeded = makeCore(home, {})
    seeded.refreshPoolFromTools()
    await seeded.ready()
    await seeded.onPreStep(makeAgent('LIVE'), { messages: [], stepKey: 's1' })
    expect(seeded.unlock('LIVE', 'webSearch').ok).toBe(true)
    await seeded.dispose()

    // 第二轮（禁用）：同名会话继续运行但未解锁 webSearch
    const core = makeCore(home, { persistence: { enabled: false } })
    core.refreshPoolFromTools()
    await core.ready()
    await core.onPreStep(makeAgent('LIVE'), { messages: [], stepKey: 's2' })
    await core.onPreStep(makeAgent('LIVE'), { messages: [], stepKey: 's3' })
    expect(core.sessionState('LIVE')!.steps).toBe(2)
    expect(core.sessionState('LIVE')!.activeSet.has('webSearch')).toBe(false)

    // 热启用：磁盘旧快照（1 步、含 webSearch）不得回盖实时状态
    expect(core.patchConfig({ persistence: { enabled: true } }).ok).toBe(true)
    await core.ready()
    await core.onPreStep(makeAgent('LIVE'), { messages: [], stepKey: 's4' })
    const live = core.sessionState('LIVE')!
    expect(live.steps).toBe(3)
    expect(live.activeSet.has('webSearch')).toBe(false)
    await core.dispose()
  })

  it('flushes pending dirty state before hot-disabling persistence, then stops writing', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v128-off-'))
    tmpDirs.push(home)
    const core = makeCore(home, { persistence: { enabled: true, flushDebounceMs: 5000 } })
    core.refreshPoolFromTools()
    await core.ready()
    await core.onPreStep(makeAgent('OFF1'), { messages: [], stepKey: 'o1' })
    expect(core.unlock('OFF1', 'webSearch').ok).toBe(true)

    // 防抖尚未触发时热禁用：应先落盘一次
    const patched = core.patchConfig({ persistence: { enabled: false } })
    expect(patched.ok).toBe(true)
    expect(core.status().gateway.persistence?.enabled).toBe(false)
    const stateFile = join(home, 'tool-gateway', 'gateway-state.json')
    const written = await waitFor(() => existsSync(stateFile))
    expect(written).toBe(true)
    expect(readFileSync(stateFile, 'utf8')).toContain('OFF1')

    // 禁用后新的状态变化不再写盘
    const before = readFileSync(stateFile, 'utf8')
    await core.onPreStep(makeAgent('OFF1'), { messages: [], stepKey: 'o2' })
    await new Promise((r) => setTimeout(r, 80))
    expect(readFileSync(stateFile, 'utf8')).toBe(before)
    await core.dispose()
  })

  it('hot-toggles cacheEnabled and auditEnabled from loaded disk state', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v128-merge-'))
    tmpDirs.push(home)

    // 第一轮：启用并写盘（含池缓存 + 审计 gateway_disposed）
    const seeded = makeCore(home, { persistence: { enabled: true } })
    seeded.refreshPoolFromTools()
    await seeded.ready()
    await seeded.onPreStep(makeAgent('M1'), {
      messages: [{ role: 'user', content: 'please read the file' }],
      stepKey: 'm1',
    })
    await seeded.dispose()

    // 第二轮：加载但关闭 cacheEnabled / auditEnabled；状态文件中额外种子化一条“幽灵”缓存条目用于区分是否应用加载
    const parsed = normalizeConfig({ workspace: { autoPull: { mode: 'off' } } }).config
    const seedStore = new StateStore({
      dir: join(home, 'tool-gateway'),
      now: () => 90_000,
      debounceMs: () => 50,
      ttlMs: () => 3_600_000,
      maxSnapshots: () => 8,
    })
    await seedStore.load()
    seedStore.setPoolCache({
      synonymsKey: JSON.stringify(parsed.synonyms),
      derived: [{ name: 'ghostCacheTool', key: 'ghost', tags: ['read'], keywords: ['read'] }],
      tokens: [],
    })
    await seedStore.flush()

    const core = makeCore(home, {
      persistence: { enabled: true, cacheEnabled: false, auditEnabled: false },
    })
    core.refreshPoolFromTools()
    await core.ready()
    expect(core.status().gateway.persistence?.loaded).toBe(true)
    const cacheSizeBefore = core.status().pool.cache?.size ?? 0
    expect(cacheSizeBefore).toBeGreaterThan(0)
    expect(core.auditQuery({ limit: 50 }).items.some((e) => e.kind === 'gateway_disposed')).toBe(
      false,
    )

    // 热开启：缓存与审计从已加载快照生效（幽灵缓存条目被应用、磁盘审计被合并恢复）
    expect(core.patchConfig({ persistence: { cacheEnabled: true, auditEnabled: true } }).ok).toBe(
      true,
    )
    expect(core.status().pool.cache?.size ?? 0).toBe(cacheSizeBefore + 1)
    const audit = core.auditQuery({ limit: 50 })
    expect(audit.items.some((e) => e.kind === 'gateway_disposed')).toBe(true)
    expect(audit.items.some((e) => e.kind === 'config_updated')).toBe(true)
    await core.dispose()
  })

  it('keeps diagnostics/status client bindings aligned for the v1.28 panel', async () => {
    expect(API.diagnostics).toBe('/api/tool-gateway/diagnostics')
    const fs = await import('node:fs/promises')
    const app = await fs.readFile(join(process.cwd(), 'src', 'client', 'app.ts'), 'utf8')
    const page = await fs.readFile(
      join(process.cwd(), 'src', 'client', 'pages', 'Diagnostics.ts'),
      'utf8',
    )
    const config =
      (await fs.readFile(join(process.cwd(), 'src', 'client', 'pages', 'Config.ts'), 'utf8')) +
      (await fs.readFile(
        join(process.cwd(), 'src', 'client', 'pages', 'config', 'form.ts'),
        'utf8',
      ))
    expect(app).toContain("'diagnostics'")
    expect(app).toContain('DiagnosticsPage')
    expect(page).toContain('API.diagnostics')
    expect(page).toContain('Pagination')
    expect(page).toContain('paginate(')
    expect(config).toContain('gateway.config.group.persistence')
    expect(config).toContain('L.persistence.sessionTtlHours.min')
  })
})
