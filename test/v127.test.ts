import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore, type AgentLike } from '../src/gateway/core.js'
import type { HostCapabilities, ToolsScopeFace } from '../src/host/adapter.js'
import type { HostToolDef } from '../src/pool/pool.js'
import { GatewayLogger } from '../src/shared/logger.js'
import { redactText } from '../src/shared/redact.js'
import { StepBuffer } from '../src/metrics/steps.js'
import { StateStore, sessionToSnapshot } from '../src/storage/state-store.js'
import { createSessionState } from '../src/session/session.js'
import { createBridge, type BridgeConfig } from '../src/bridge/routes.js'
import { ERROR_MESSAGES, httpStatusOfCode } from '../src/bridge/http.js'
import type { GatewayServiceFace } from '../src/bridge/service.js'
import { AuditLog } from '../src/metrics/audit.js'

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

const BASE_CFG: BridgeConfig = {
  enabled: true,
  maxBodyBytes: 262144,
  timeoutMs: 60000,
  writeRatePerSec: 100,
  writeRateBurst: 100,
  readRatePerSec: 100,
  readRateBurst: 100,
}

const tmpDirs: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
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
    session: { id, header: { cwd: 'C:\\Proj\\V127' } },
    ctx: { tools },
  }
}

class MockReq extends EventEmitter {
  method = 'GET'
  url = '/'
  headers: Record<string, string> = { host: '127.0.0.1:4321' }
  socket: { remoteAddress?: string; encrypted?: boolean } = { remoteAddress: '127.0.0.1' }
  resume(): void {}
}

class MockRes {
  statusCode = 0
  headers: Record<string, string | string[]> = {}
  chunks: string[] = []
  writableEnded = false
  headersSent = false
  setHeader(key: string, value: string | string[]): void {
    this.headers[key.toLowerCase()] = value
  }
  end(body?: string): void {
    if (body !== undefined) this.chunks.push(body)
    this.writableEnded = true
    this.headersSent = true
  }
  json(): any {
    return JSON.parse(this.chunks.join(''))
  }
}

async function callBridge(
  bridge: ReturnType<typeof createBridge>,
  method: string,
  url: string,
): Promise<MockRes> {
  const req = new MockReq()
  req.method = method
  req.url = url
  const res = new MockRes()
  await bridge.handle(req as never, res as never)
  return res
}

describe('v1.27 unified redaction, logger and step buffer', () => {
  it('redacts absolute paths, secrets and control characters', () => {
    const out = redactText(
      'open C:\\Users\\alice\\secret\\a.txt and /home/alice/project/x failed; Bearer abc.def token=xyz123',
      160,
    )
    expect(out).not.toContain('alice')
    expect(out).not.toContain('xyz123')
    expect(out).not.toContain('abc.def')
    expect(out).toContain('<path>')
    expect(out).toContain('<redacted>')
    expect(redactText('plain error message')).toBe('plain error message')
    expect(redactText('x'.repeat(100), 80)).toHaveLength(80)
    expect(redactText('a\u0000b\nc')).toBe('a b c')
  })

  it('logger gates info by config, forwards warn/error, throttles and bounds the ring', () => {
    let t = 0
    const lines: Array<{ level: string; line: string }> = []
    let infoOn = false
    const log = new GatewayLogger({
      sink: {
        info: (line) => lines.push({ level: 'info', line }),
        warn: (line) => lines.push({ level: 'warn', line }),
        error: (line) => lines.push({ level: 'error', line }),
      },
      now: () => t,
      infoEnabled: () => infoOn,
      ringSize: 10,
      throttleWindowMs: 1000,
      throttleMax: 2,
    })
    log.info('quiet_event', { a: 1 })
    expect(lines).toHaveLength(0)
    expect(log.recent(10)).toHaveLength(1)
    infoOn = true
    log.info('visible_event', { tool: 'readFile' })
    expect(lines[0]?.level).toBe('info')
    expect(lines[0]?.line).toContain('visible_event')

    for (let i = 0; i < 5; i += 1) {
      log.warn('same_event', {
        summary: new Error('open C:\\Users\\alice\\secret\\a.txt token=abc123'),
      })
    }
    const warned = lines.filter((l) => l.level === 'warn')
    expect(warned).toHaveLength(2)
    expect(warned[0]?.line).toContain('<path>')
    expect(warned[0]?.line).not.toContain('alice')
    expect(warned[0]?.line).not.toContain('abc123')
    expect(log.stats().suppressed).toBe(3)
    t += 1000
    log.warn('same_event', { summary: 'after window' })
    expect(log.recent(1)[0]?.suppressed).toBe(3)

    for (let i = 0; i < 20; i += 1) log.debug(`ring_event_${i}`, { i })
    expect(log.recent(100).length).toBe(10)
    expect(log.stats().dropped).toBeGreaterThan(0)
  })

  it('StepBuffer warns on churn crossing with cooldown and keeps a bounded ring', () => {
    const warnings: Array<{ step: number; changes: number }> = []
    const buf = new StepBuffer(
      () => 5,
      () => 6,
      () => 1000,
    )
    for (let i = 1; i <= 20; i += 1) {
      buf.record(
        {
          changed: i <= 7,
          visible: 3,
          tokens: 120,
          fingerprint: 'fp',
          added: 0,
          removed: 0,
          blocked: 0,
          candidates: 1,
        },
        (w) => warnings.push({ step: w.step, changes: w.changes }),
      )
    }
    expect(warnings).toEqual([{ step: 20, changes: 7 }])
    for (let i = 21; i <= 39; i += 1) {
      buf.record(
        {
          changed: true,
          visible: 3,
          tokens: 120,
          fingerprint: 'fp',
          added: 1,
          removed: 0,
          blocked: 0,
          candidates: 1,
        },
        (w) => warnings.push({ step: w.step, changes: w.changes }),
      )
    }
    expect(warnings).toHaveLength(1)
    buf.record(
      {
        changed: true,
        visible: 3,
        tokens: 120,
        fingerprint: 'fp',
        added: 1,
        removed: 0,
        blocked: 0,
        candidates: 1,
      },
      (w) => warnings.push({ step: w.step, changes: w.changes }),
    )
    expect(warnings).toHaveLength(2)
    expect(warnings[1]?.step).toBe(40)
    const stats = buf.stats()
    expect(stats.recorded).toBe(40)
    expect(stats.churnWarnings).toBe(2)
    expect(stats.buffered).toBe(5)
    expect(buf.recent(50)).toHaveLength(5)
  })
})

describe('v1.27 core observability and diagnostics', () => {
  it('records step summaries, errors and diagnostics with sanitized summaries', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v127-core-'))
    tmpDirs.push(home)
    const core = new GatewayCore({
      config: {
        workspace: { autoPull: { mode: 'off' } },
        metrics: { stepBufferSize: 100, churnWarnPer20Steps: 2 },
      },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
      now: () => 70_000,
    })
    core.refreshPoolFromTools()
    await core.ready()
    await core.onPreStep(makeAgent('V127A'), {
      messages: [{ role: 'user', content: 'please read the file' }],
      stepKey: 's1',
    })
    core.recordError(
      'unit_scope',
      new Error('failed at C:\\Users\\alice\\secret\\file.txt token=abc123'),
      'GW-E-604',
    )
    core.recordError('unit_scope', 'second failure', 'GW-E-604')

    const diag = core.diagnostics()
    expect(diag.version).toBe('1.33.0')
    expect(diag.steps.stats.recorded).toBe(1)
    expect(diag.steps.recent).toHaveLength(1)
    expect(typeof diag.steps.recent[0]?.visible).toBe('number')
    expect(diag.steps.recent[0]?.tokens).toBeGreaterThanOrEqual(0)
    expect(typeof diag.steps.recent[0]?.fingerprint).toBe('string')
    expect(diag.metrics['steps_total']).toBe(1)
    expect(diag.metrics['errors_total{scope=unit_scope}']).toBe(2)
    expect(diag.errors[0]?.scope).toBe('unit_scope')
    expect(diag.errors[0]?.count).toBe(2)
    expect(diag.errors[0]?.summary).toBe('second failure')
    const errLogs = diag.logs.filter((l) => l.event === 'error_recorded')
    expect(errLogs.length).toBeGreaterThanOrEqual(2)
    expect(errLogs.some((l) => JSON.stringify(l.fields ?? {}).includes('<path>'))).toBe(true)
    expect(JSON.stringify(errLogs)).not.toContain('alice')
    expect(diag.logs.some((l) => l.event === 'error_recorded')).toBe(true)

    const status = core.status()
    expect(status.gateway.errors?.[0]?.scope).toBe('unit_scope')
    expect(status.gateway.apiVersion).toBe('1.33.0')
    await core.dispose()
    const events = core.log.recent(100)
    expect(events.some((l) => l.event === 'dispose_complete')).toBe(true)
  })

  it('logs bounded dispose timeout warnings', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tg-v127-dispose-'))
    tmpDirs.push(home)
    const core = new GatewayCore({
      config: { workspace: { autoPull: { mode: 'off' } } },
      env: { DSH_HOME: home } as NodeJS.ProcessEnv,
      stateDir: join(home, 'tool-gateway'),
      capabilities: CAPS,
      toolsSource: () => DEFS,
      now: () => 80_000,
      disposeBudgetMs: 60,
    })
    core.refreshPoolFromTools()
    await core.ready()
    await core.onPreStep(makeAgent('V127B'), { messages: [], stepKey: 'd1' })
    vi.spyOn(core, 'flushUsage').mockReturnValue(new Promise<void>(() => {}))
    await core.dispose()
    const events = core.log.recent(100).map((e) => e.event)
    expect(events).toContain('dispose_flush_timeout')
    expect(events).toContain('dispose_complete')
  })

  it('audit sanitizes free text paths and secrets in details', () => {
    const log = new AuditLog({ now: () => 1000, maxEntries: () => 100, retentionDays: () => 7 })
    log.push({
      kind: 'pool_rebuild_failed',
      actor: 'system',
      detail: { error: 'EACCES at C:\\Users\\alice\\private\\workspace\\a.json token=secret999' },
    })
    const detail = log.list()[0]?.detail as Record<string, unknown>
    expect(String(detail.error)).toContain('<path>')
    expect(String(detail.error)).not.toContain('alice')
    expect(String(detail.error)).not.toContain('secret999')
  })

  it('reports state store write failures through onWriteFailed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tg-v127-store-'))
    tmpDirs.push(dir)
    const blocked = join(dir, 'not-a-directory')
    writeFileSync(blocked, 'file')
    const failures: number[] = []
    const store = new StateStore({
      dir: blocked,
      now: () => 1000,
      debounceMs: () => 50,
      ttlMs: () => 3_600_000,
      maxSnapshots: () => 8,
      onWriteFailed: (n) => failures.push(n),
    })
    await store.load()
    const st = createSessionState('S1', 1000)
    store.putSession(sessionToSnapshot(st, undefined, 1000))
    await expect(store.flush()).rejects.toThrow('state_persist_failed')
    expect(store.stats().writeFailures).toBe(1)
    expect(failures).toEqual([1])
  })

  it('serves GET /diagnostics, sets request ids and logs unexpected bridge errors', async () => {
    const diagFixture = {
      version: '1.27.0',
      apiVersion: '1.27.0',
      now: 1,
      metrics: {},
      errors: [],
      steps: {
        stats: {
          recorded: 0,
          changes: 0,
          churnWarnings: 0,
          buffered: 0,
          max: 1000,
          threshold: 6,
          windowChanges: 0,
        },
        recent: [],
      },
      logs: [],
      logStats: {
        emitted: 0,
        suppressed: 0,
        dropped: 0,
        byLevel: { debug: 0, info: 0, warn: 0, error: 0 },
      },
    }
    const httpErrors: Array<{ code: string; status: number; rid: string; path: string }> = []
    const okBridge = createBridge({
      config: BASE_CFG,
      getService: () =>
        ({
          status: () => ({ sessions: [] }),
          diagnostics: () => diagFixture,
        }) as unknown as GatewayServiceFace,
      onHttpError: (info) =>
        httpErrors.push({ code: info.code, status: info.status, rid: info.rid, path: info.path }),
    })
    const diag = await callBridge(okBridge, 'GET', '/api/tool-gateway/diagnostics')
    expect(diag.statusCode).toBe(200)
    expect(diag.json().ok).toBe(true)
    expect(diag.json().data.version).toBe('1.27.0')
    expect(typeof diag.headers['x-request-id']).toBe('string')

    const minimalBridge = createBridge({
      config: BASE_CFG,
      getService: () => ({ status: () => ({ sessions: [] }) }) as unknown as GatewayServiceFace,
      onHttpError: (info) =>
        httpErrors.push({ code: info.code, status: info.status, rid: info.rid, path: info.path }),
    })
    const missing = await callBridge(minimalBridge, 'GET', '/api/tool-gateway/diagnostics')
    expect(missing.statusCode).toBe(503)
    expect(missing.json().code).toBe('GW-E-604')

    const recorded: unknown[] = []
    const brokenBridge = createBridge({
      config: BASE_CFG,
      getService: () =>
        ({
          status: () => {
            throw new Error('boom at C:\\Users\\alice\\secret.txt')
          },
          recordError: (...args: unknown[]) => recorded.push(args),
        }) as unknown as GatewayServiceFace,
      onHttpError: (info) =>
        httpErrors.push({ code: info.code, status: info.status, rid: info.rid, path: info.path }),
    })
    const broken = await callBridge(brokenBridge, 'GET', '/api/tool-gateway/status')
    expect(broken.statusCode).toBe(500)
    expect(broken.json().code).toBe('GW-E-604')
    expect(typeof broken.headers['x-request-id']).toBe('string')
    expect(recorded).toHaveLength(1)
    expect(
      httpErrors.some(
        (e) => e.status === 500 && e.code === 'GW-E-604' && e.path === '/api/tool-gateway/status',
      ),
    ).toBe(true)
  })

  it('keeps the error catalog consistent', () => {
    const codes = Object.keys(ERROR_MESSAGES)
    expect(codes.length).toBeGreaterThanOrEqual(38)
    for (const code of codes) {
      expect(code).toMatch(/^GW-E-\d{3}$/)
      expect(ERROR_MESSAGES[code]?.length).toBeGreaterThan(0)
      const st = httpStatusOfCode(code)
      expect(st).toBeGreaterThanOrEqual(400)
      expect(st).toBeLessThan(600)
    }
  })
})
