import { EventEmitter } from 'node:events'
import { createBridge, type BridgeConfig } from '../../src/bridge/routes.js'

import type {
  GatewayServiceFace,
  WorkspaceDetail,
  WorkspaceSummary,
} from '../../src/bridge/service.js'
export class MockReq extends EventEmitter {
  method = 'GET'
  url = '/'
  headers: Record<string, string> = {}
  socket: { remoteAddress?: string; encrypted?: boolean } = { remoteAddress: '127.0.0.1' }
  resumeCount = 0
  resume(): void {
    this.resumeCount += 1
  }
}

export class MockRes {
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

  get text(): string {
    return this.chunks.join('')
  }

  json(): any {
    return JSON.parse(this.text)
  }
}

export const BASE_CFG: BridgeConfig = {
  enabled: true,
  maxBodyBytes: 262144,
  timeoutMs: 60000,
  writeRatePerSec: 100,
  writeRateBurst: 100,
  readRatePerSec: 100,
  readRateBurst: 100,
}

export function summary(rev: number): WorkspaceSummary {
  return {
    index: 'w1',
    displayName: 'proj-a',
    pathTail: 'project-a',
    configured: true,
    mode: 'custom',
    revision: rev,
    sessionCount: 1,
    pinnedCount: 1,
    deniedCount: 0,
    pendingSuggestions: 0,
  }
}

export function detail(rev: number): WorkspaceDetail {
  return {
    ...summary(rev),
    tools: [],
    scope: { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] },
    autoPull: {
      mode: 'suggest',
      effective: { minCalls: 3, minSessions: 2, windowDays: 14, cooldownDays: 7, maxPerWeek: 3 },
    },
    preview: {
      pinnedCount: 1,
      deniedCount: 0,
      eligibleCount: 2,
      seedTokens: 100,
      allTokens: 1000,
      savedRatio: 0.9,
      conflicts: [],
    },
  }
}

export function makeService(overrides: Partial<GatewayServiceFace> & Record<string, unknown> = {}) {
  const calls: string[] = []
  const state = {
    revision: 3,
    cfg: { enabled: true, maxActiveTools: 60 } as Record<string, unknown>,
    detail: detail(2),
    deleted: false,
  }
  const svc: GatewayServiceFace & Record<string, unknown> = {
    apiVersion: '1.19.0',
    status(agentId?: string) {
      calls.push(`status:${agentId ?? ''}`)
      return {
        gateway: { version: '1.19.0', apiVersion: '1.19.0' },
        pool: { total: 6 },
        sessions: [{ index: 's1', startedAt: 1, steps: 2, activeCount: 1 }],
        session: agentId === 'agent-1' ? { index: 's1', activeSet: ['c1'] } : null,
      }
    },
    explain(agentId: string, tool: string) {
      calls.push(`explain:${agentId}:${tool}`)
      return {
        tool,
        inPool: true,
        managed: true,
        baseCandidate: false,
        state: 'absent',
        nextStepHint: 'hint',
      }
    },
    unlock(agentId: string | undefined, tool: string) {
      calls.push(`unlock:${agentId ?? ''}:${tool}`)
      return tool === 'blocked' ? { ok: false, code: 'GW-E-307' } : { ok: true, activeSetSize: 2 }
    },
    deny(_agentId: string | undefined, tool: string) {
      calls.push(`deny:${tool}`)
      return { ok: true, activeSetSize: 1 }
    },
    undeny(_agentId: string | undefined, tool: string) {
      calls.push(`undeny:${tool}`)
      return { ok: true, activeSetSize: 1 }
    },
    listWorkspaces() {
      return [summary(state.detail.revision)]
    },
    getWorkspace(index: string) {
      return index === 'w1' && !state.deleted ? state.detail : null
    },
    async putWorkspace(index: string, patch, opts) {
      calls.push(`putWorkspace:${index}:${opts.ifMatch}`)
      if (index !== 'w1') return { ok: false, code: 'GW-E-612' }
      if (opts.ifMatch !== state.detail.revision)
        return { ok: false, code: 'GW-E-609', currentRevision: state.detail.revision }
      const mode = (patch as { mode?: 'inherit' | 'custom' }).mode ?? state.detail.mode
      state.detail = { ...state.detail, mode, revision: state.detail.revision + 1 }
      return { ok: true, detail: state.detail }
    },
    async deleteWorkspace(index: string, opts) {
      calls.push(`deleteWorkspace:${index}:${opts.ifMatch}`)
      if (index !== 'w1') return { ok: false, code: 'GW-E-612' }
      if (opts.ifMatch !== state.detail.revision)
        return { ok: false, code: 'GW-E-609', currentRevision: state.detail.revision }
      state.deleted = true
      return {
        ok: true,
        detail: { ...detail(0), configured: false, mode: 'inherit', pinnedCount: 0 },
      }
    },
    async actWorkspaceSuggestion(index: string, toolName: string, action, opts) {
      calls.push(`suggest:${index}:${toolName}:${action}:${opts.ifMatch}`)
      if (index !== 'w1') return { ok: false, code: 'GW-E-612' }
      if (opts.ifMatch !== state.detail.revision) return { ok: false, code: 'GW-E-609' }
      if (toolName === 'nope') return { ok: false, code: 'GW-E-610' }
      state.detail = { ...state.detail, revision: state.detail.revision + 1 }
      return { ok: true, detail: state.detail }
    },
    agentIdOfSessionIndex(index: string) {
      return index === 's1' ? 'agent-1' : null
    },
    poolEntries(agentId?: string) {
      calls.push(`pool:${agentId ?? ''}`)
      const entries = [
        {
          name: 'a1',
          managed: true,
          available: true,
          tokens: 10,
          tags: ['read'],
          baseCandidate: true,
          state: 'active',
          pluginId: 'pa',
        },
        {
          name: 'b1',
          managed: true,
          available: true,
          tokens: 20,
          tags: ['write'],
          baseCandidate: false,
          state: 'denied',
          pluginId: 'pb',
        },
        {
          name: 'c1',
          managed: false,
          available: false,
          reasonCode: 'SERVICE_DOWN',
          tokens: null,
          tags: ['web'],
          baseCandidate: false,
          state: 'manual',
          pluginId: 'pc',
        },
      ]
      return entries
    },
    auditEvents(limit?: number, kind?: string) {
      calls.push(`audit:${limit}:${kind ?? ''}`)
      return [{ ts: 1, kind: 'unlock', actor: 'user' }]
    },
    getConfig() {
      return { revision: state.revision, config: state.cfg }
    },
    updateConfig(patch: unknown, opts: { ifMatch: number }) {
      calls.push(`updateConfig:${opts.ifMatch}`)
      if (opts.ifMatch !== state.revision)
        return { ok: false, code: 'GW-E-605', revision: state.revision }
      state.revision += 1
      state.cfg = { ...state.cfg, ...(patch as Record<string, unknown>) }
      return { ok: true, revision: state.revision, config: state.cfg }
    },
    ...overrides,
  }
  return { svc, state, calls }
}

export async function call(
  bridge: ReturnType<typeof createBridge>,
  method: string,
  url: string,
  opts: {
    body?: unknown
    rawBody?: string
    headers?: Record<string, string>
    remote?: string
    encrypted?: boolean
  } = {},
): Promise<MockRes> {
  const req = new MockReq()
  req.method = method
  req.url = url
  req.headers = {
    host: '127.0.0.1:4321',
    'x-dsh-tg-desktop': '1',
    ...(opts.body !== undefined || opts.rawBody !== undefined
      ? { 'content-type': 'application/json' }
      : {}),
    ...opts.headers,
  }
  req.socket = {
    remoteAddress: opts.remote ?? '127.0.0.1',
    ...(opts.encrypted ? { encrypted: true } : {}),
  }
  const raw = opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined)
  if (raw !== undefined) {
    req.headers['content-length'] = String(Buffer.byteLength(raw))
    setImmediate(() => {
      req.emit('data', Buffer.from(raw))
      req.emit('end')
    })
  } else {
    setImmediate(() => req.emit('end'))
  }
  const res = new MockRes()
  await bridge.handle(req as never, res as never)
  return res
}

export function bridgeFor(
  svc: GatewayServiceFace | null,
  cfg: Partial<BridgeConfig> = {},
  now?: () => number,
) {
  const merged = { ...BASE_CFG, ...cfg }
  return createBridge({ getService: () => svc, config: merged, now })
}
