import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GatewayCore } from '../src/gateway/core.js'
import { createBridge, SESSION_BASE } from '../src/bridge/routes.js'
import { normalizeBridgeConfig } from '../src/bridge/config.js'
import { sessionRefOf } from '../src/shared/session-ref.js'
import {
  SESSION_TOOLSET_BACKUP,
  SESSION_TOOLSET_FILE,
  SessionToolsetStore,
  normalizeSessionToolsetPatch,
  parseSessionToolsetsFile,
} from '../src/session/toolset-store.js'
import { CAPS, DEFS, MANIFESTS, makeAgent, msg } from './helpers/core-fixture.js'
import { call } from './helpers/bridge-fixture.js'

const tmpDirs: string[] = []
const cleanup = (): void => {
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true })
}
const tempHome = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'tg-v139-'))
  tmpDirs.push(d)
  return d
}

describe('v1.39 session toolset store', () => {
  it('normalizes and rejects invalid patches', () => {
    expect(normalizeSessionToolsetPatch({ mode: 'inherit', added: ['a'], removed: ['b'] })).toEqual(
      {
        mode: 'inherit',
        added: [],
        removed: [],
      },
    )
    expect(
      normalizeSessionToolsetPatch({ mode: 'custom', added: ['b', 'a', 'a'], removed: ['c'] }),
    ).toEqual({
      mode: 'custom',
      added: ['a', 'b'],
      removed: ['c'],
    })
    expect(
      normalizeSessionToolsetPatch({ mode: 'custom', added: ['a'], removed: ['a'] }),
    ).toBeNull()
    expect(normalizeSessionToolsetPatch({ mode: 'custom', added: ['bad name!'] })).toBeNull()
    expect(normalizeSessionToolsetPatch({ mode: 'nope' })).toBeNull()
    expect(normalizeSessionToolsetPatch({ mode: 'custom', added: 'a' })).toBeNull()
    expect(normalizeSessionToolsetPatch({ mode: 'custom', added: Array(513).fill('a') })).toBeNull()
  })

  it('persists atomically with checksum, backup fallback, and revision conflict', async () => {
    try {
      const dir = tempHome()
      const store = new SessionToolsetStore()
      await store.load(dir)
      expect(store.state()).toEqual({ entries: 0, degraded: 'none' })
      const ref = sessionRefOf('sess-a') as string
      const r1 = await store.put(ref, { mode: 'custom', added: ['a2'], removed: ['b1'] }, 0, 1000)
      expect(r1.ok).toBe(true)
      if (r1.ok) expect(r1.entry.revision).toBe(1)
      const conflict = await store.put(ref, { mode: 'inherit' }, 0, 1001)
      expect(conflict).toEqual({ ok: false, code: 'GW-E-613' })
      const text = readFileSync(join(dir, SESSION_TOOLSET_FILE), 'utf8')
      const parsed = parseSessionToolsetsFile(text)
      expect(parsed.ok).toBe(true)
      expect(text).not.toContain('sess-a')

      const r2 = await store.put(ref, { mode: 'inherit' }, 1, 1002)
      expect(r2.ok).toBe(true)
      if (r2.ok) {
        expect(r2.entry).toMatchObject({ mode: 'inherit', revision: 2, added: [], removed: [] })
      }
      // 主文件损坏 → 从 .bak（v1 写入前的旧主文件）回退
      writeFileSync(join(dir, SESSION_TOOLSET_FILE), '{"version":1,"broken":true}', 'utf8')
      const reload = new SessionToolsetStore()
      await reload.load(dir)
      expect(reload.state()).toEqual({ entries: 1, degraded: 'backup' })
      expect(reload.view(ref)).toMatchObject({
        mode: 'custom',
        revision: 1,
        added: ['a2'],
        removed: ['b1'],
      })

      // 主文件与备份同时损坏 → 重置为空并保留 degraded 标记
      writeFileSync(join(dir, SESSION_TOOLSET_FILE), 'oops', 'utf8')
      writeFileSync(join(dir, SESSION_TOOLSET_BACKUP), 'oops', 'utf8')
      const reset = new SessionToolsetStore()
      await reset.load(dir)
      expect(reset.state()).toEqual({ entries: 0, degraded: 'reset' })
      expect(reset.view(ref)).toMatchObject({ mode: 'inherit', revision: 0 })
    } finally {
      cleanup()
    }
  })

  it('evicts least-recently-updated entry when reaching the 512 key cap', async () => {
    try {
      const dir = tempHome()
      const store = new SessionToolsetStore()
      await store.load(dir)
      const firstRef = sessionRefOf('evict-0') as string
      let t = 10
      for (let i = 0; i < 512; i++) {
        const ref = i === 0 ? firstRef : (sessionRefOf(`evict-${i}`) as string)
        const r = await store.put(ref, { mode: 'custom', added: ['a1'], removed: [] }, 0, t++)
        expect(r.ok).toBe(true)
      }
      const firstAgain = await store.put(
        firstRef,
        { mode: 'custom', added: ['a1'], removed: [] },
        1,
        t++,
      )
      expect(firstAgain.ok).toBe(true)
      const newRef = sessionRefOf('evict-new') as string
      const r = await store.put(newRef, { mode: 'custom', added: ['a1'], removed: [] }, 0, t++)
      expect(r.ok).toBe(true)
      expect(store.state().entries).toBe(512)
      // 最久未更新的第二个键被淘汰，firstRef 因刚更新而保留
      expect(store.view(sessionRefOf('evict-1') as string).revision).toBe(0)
      expect(store.view(firstRef).revision).toBe(2)
      expect(store.view(newRef).revision).toBe(1)
      expect(readFileSync(join(dir, SESSION_TOOLSET_FILE), 'utf8').length).toBeGreaterThan(0)
    } finally {
      cleanup()
    }
  }, 20000)
})

describe('v1.39 gateway session toolset integration', () => {
  const build = (home?: string) => {
    const dshHome = home ?? tempHome()
    const hostRef = sessionRefOf('sess-host')
    const facts = [
      {
        id: 'hw1',
        path: '/work/demo',
        title: 'Demo Workspace',
        sessionCount: 1,
        sessions: [{ ref: hostRef, presetId: 'standard' }],
      },
    ]
    const core = new GatewayCore({
      config: { admissionPolicy: 'open', workspace: { enabled: true } },
      env: { DSH_HOME: dshHome } as NodeJS.ProcessEnv,
      capabilities: CAPS,
      toolsSource: () => DEFS,
      now: () => 1_700_000_000_000,
      hostWorkspaces: { supported: () => true, read: () => facts },
      resolvePresetId: (agent) =>
        (agent as { sessionId?: string }).sessionId === 'sess-host' ? 'standard' : null,
    })
    core.refreshPoolFromTools()
    for (const m of MANIFESTS) core.declare(m as never)
    core.setInternalTools(['gateway_tools'])
    core.setHostPresetTools({ standard: ['a1', 'b1'] }, [])
    const agent = makeAgent('sess-host', '/work/demo')
    return { core, agent, hostRef: hostRef as string, dshHome }
  }

  it('applies overrides on next step, honors workspace hard bounds, and restores inherit', async () => {
    try {
      const { core, agent, hostRef } = build()
      await core.init()
      const initial = core.getSessionToolset(hostRef)
      expect(initial?.effective.baseTools).toEqual(expect.arrayContaining(['a1', 'b1']))
      expect(initial?.override).toEqual({ mode: 'inherit', revision: 0, added: [], removed: [] })

      core.onAgentCreated(agent)
      await core.onPreStep(agent, msg('first'))
      const entry = core.sessions.list()[0]
      expect(entry?.state.activeSet.has('b1')).toBe(true)

      const put = await core.putSessionToolset(
        hostRef,
        { mode: 'custom', removed: ['b1'] },
        { ifMatch: 0 },
      )
      expect(put).toMatchObject({
        ok: true,
        detail: { revision: 1, override: { mode: 'custom', revision: 1, removed: ['b1'] } },
      })
      expect(put.detail?.effective.baseTools).not.toContain('b1')
      expect(put.detail?.tools.find((t) => t.name === 'b1')?.state).toBe('excluded')
      expect(core.auditLog.list().some((e) => e.kind === 'session_toolset_changed')).toBe(true)
      expect(JSON.stringify(core.auditLog.list())).not.toContain('sess-host')

      const stale = await core.putSessionToolset(
        hostRef,
        { mode: 'custom', removed: ['b1'] },
        { ifMatch: 0 },
      )
      expect(stale).toEqual({ ok: false, code: 'GW-E-613' })
      expect(entry?.state.needBaseResolve).toBe(true)
      await core.onPreStep(agent, msg('second'))
      expect(entry?.state.activeSet.has('b1')).toBe(false)
      expect(entry?.state.baseSet).not.toContain('b1')

      const restore = await core.putSessionToolset(hostRef, { mode: 'inherit' }, { ifMatch: 1 })
      expect(restore).toMatchObject({
        ok: true,
        detail: { revision: 2, override: { mode: 'inherit', revision: 2 } },
      })
      await core.onPreStep(agent, msg('third'))
      expect(entry?.state.activeSet.has('b1')).toBe(true)
      expect(entry?.state.baseSet).toContain('b1')

      // 工作空间 denied 恒为硬上界：会话 added 不能突破；removed 仍可移除工作空间 pinned
      const w = core.getWorkspace('w1')
      const wsPut = await core.putWorkspace('w1', { denied: ['a1'] }, { ifMatch: w?.revision ?? 0 })
      expect(wsPut.ok).toBe(true)
      const denied = core.getSessionToolset(hostRef)
      expect(denied?.effective.baseTools).not.toContain('a1')
      const put2 = await core.putSessionToolset(
        hostRef,
        { mode: 'custom', added: ['a1'] },
        { ifMatch: 2 },
      )
      expect(put2.ok).toBe(true)
      expect(put2.detail?.effective.baseTools).not.toContain('a1')
      expect(put2.detail?.effective.conflicts.map((c) => c.code)).toContain(
        'SESSION_ADD_WORKSPACE_DENIED',
      )
      expect(put2.detail?.revision).toBe(3)
    } finally {
      cleanup()
    }
  })

  it('reloads persisted override after restart and serves PUT via HTTP bridge', async () => {
    try {
      const home = tempHome()
      const first = build(home)
      await first.core.init()
      const bridge = createBridge({
        getService: () => first.core,
        config: normalizeBridgeConfig({ enabled: true }),
      })
      const origin = 'http://127.0.0.1:4321'
      const put = await call(bridge, 'PUT', `${SESSION_BASE}/${first.hostRef}/toolset`, {
        headers: { 'content-type': 'application/json', origin, 'if-match': '"0"' },
        rawBody: JSON.stringify({ mode: 'custom', removed: ['b1'] }),
        origin,
      })
      expect(put.statusCode).toBe(200)
      expect(put.json().data.revision).toBe(1)
      expect(put.json().data.override.removed).toEqual(['b1'])
      expect(put.text ?? '').not.toContain('sess-host')

      const stale = await call(bridge, 'PUT', `${SESSION_BASE}/${first.hostRef}/toolset`, {
        headers: { 'content-type': 'application/json', origin, 'if-match': '"0"' },
        rawBody: JSON.stringify({ mode: 'inherit' }),
        origin,
      })
      expect(stale.statusCode).toBe(409)
      expect(stale.json().code).toBe('GW-E-613')

      const missingHeader = await call(bridge, 'PUT', `${SESSION_BASE}/${first.hostRef}/toolset`, {
        headers: { 'content-type': 'application/json', origin },
        rawBody: JSON.stringify({ mode: 'inherit' }),
        origin,
      })
      expect(missingHeader.statusCode).toBe(400)
      expect(missingHeader.json().code).toBe('GW-E-601')

      const invalidBody = await call(bridge, 'PUT', `${SESSION_BASE}/${first.hostRef}/toolset`, {
        headers: { 'content-type': 'application/json', origin, 'if-match': '"1"' },
        rawBody: JSON.stringify({ mode: 'custom', added: ['bad name!'] }),
        origin,
      })
      expect(invalidBody.statusCode).toBe(400)
      expect(invalidBody.json().code).toBe('GW-E-614')

      const crossOrigin = await call(bridge, 'PUT', `${SESSION_BASE}/${first.hostRef}/toolset`, {
        headers: {
          'content-type': 'application/json',
          origin: 'http://evil.example',
          'if-match': '"1"',
        },
        rawBody: JSON.stringify({ mode: 'inherit' }),
        origin: 'http://evil.example',
      })
      expect(crossOrigin.statusCode).toBe(403)

      const missing = await call(bridge, 'PUT', `${SESSION_BASE}/sr_0000000000000000/toolset`, {
        headers: { 'content-type': 'application/json', origin, 'if-match': '"0"' },
        rawBody: JSON.stringify({ mode: 'inherit' }),
        origin,
      })
      expect(missing.statusCode).toBe(404)
      expect(missing.json().code).toBe('GW-E-504')

      const second = build(home)
      await second.core.init()
      const detail = second.core.getSessionToolset(second.hostRef)
      expect(detail?.override).toMatchObject({ mode: 'custom', revision: 1, removed: ['b1'] })
      mkdirSync(home, { recursive: true })
    } finally {
      cleanup()
    }
  })
})
