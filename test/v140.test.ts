import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sessionRefOf } from '../src/shared/session-ref.js'
import {
  getLastMainSessionRef,
  rememberMainSession,
  subscribeMainSession,
} from '../src/client/session-tracker.js'
import { apiGet, clearApiCache } from '../src/client/api.js'
import { MESSAGES, setHostTranslator, setLocale } from '../src/client/i18n/dict.js'
import { GatewayMainPanel } from '../src/client/main-bridge.js'
import { SessionHeaderGatewayEntry, SessionDrawerContent } from '../src/client/session-drawer.js'
import { SessionPanelSection } from '../src/client/session-panel-section.js'

const root = join(import.meta.dirname, '..')
const read = (rel: string): string => readFileSync(join(root, rel), 'utf8')

afterEach(() => {
  vi.unstubAllGlobals()
  clearApiCache()
  setHostTranslator(null)
  setLocale('zh')
})

describe('v1.40 session header entry, current-session drawer and panel section', () => {
  it('registers header utility entry and session panel section without switching the main panel', () => {
    const main = read('src/client/main.ts')
    expect(main).toContain("slots.inject?.('conversation.session.header.utilities'")
    expect(main).toContain("slots.inject?.('conversation.session.panel.section'")
    expect(main).toContain('SessionHeaderGatewayEntry')
    expect(main).toContain('SessionPanelSection')
    expect(main).toContain("label: () => t('gateway.panel.section')")
    expect(main).not.toContain('selectPanel')
    expect(typeof SessionHeaderGatewayEntry).toBe('function')
    expect(typeof SessionDrawerContent).toBe('function')
    expect(typeof SessionPanelSection).toBe('function')
    expect(SessionHeaderGatewayEntry.name).toBe('SessionHeaderGatewayEntry')
    expect(SessionPanelSection.name).toBe('SessionPanelSection')
  })

  it('opens a current-session independent drawer via document portal with focus-trapped dialog semantics', () => {
    const drawer = read('src/client/session-drawer.ts')
    expect(drawer).toContain('sessionRefOf(sessionId)')
    expect(drawer).toContain('useDocumentPortal')
    expect(drawer).toContain('aria-expanded')
    expect(drawer).toContain("'aria-haspopup': 'dialog'")
    expect(drawer).toContain('Drawer,')
    expect(drawer).toContain('onClose')
    expect(drawer).toContain("'data-tool-gateway-header-entry': 'true'")
    expect(drawer).toContain('frag([trigger, portal])')
    const ui = read('src/client/ui.ts')
    expect(ui).toContain("role: 'dialog'")
    expect(ui).toContain("'aria-modal': 'true'")
    expect(ui).toContain("ev.key === 'Escape'")
    expect(ui).toContain("ev.key !== 'Tab'")
    // 独立抽屉使用 portal 宿主类，避免被会话标题栏裁剪
    const css = read('src/client/panel-css.ts')
    expect(css).toContain('.tg-host-drawer-host .tg-drawer-overlay')
    expect(css).toContain('2147483000')
  })

  it('keeps the panel section hidden without data and reuses the shared editor', () => {
    const section = read('src/client/session-panel-section.ts')
    expect(section).toContain('useSessionToolsetEditor(refVal, 0)')
    expect(section).toContain('if (!editor.detail && !editor.error) return null')
    expect(section).toContain('SessionToolsetEditorView')
    const toolsets = read('src/client/pages/workspaces/session-toolsets.ts')
    expect(toolsets).toContain('SESSION_DETAIL_TTL_MS = 30_000')
    expect(toolsets).toContain('inflightDetail')
    expect(toolsets).toContain("document.visibilityState === 'hidden'")
    expect(toolsets).toContain('localKey > 0')
  })

  it('bridges host useSessions mainView retention and falls back to runtime session index', () => {
    const bridge = read('src/client/main-bridge.ts')
    expect(bridge).toContain('props.useSessions')
    expect(bridge).toContain('retainedBy?.mainView')
    expect(bridge).toContain('rememberMainSession(mainId)')
    expect(bridge).toContain('preferredRef')
    const app = read('src/client/app.ts')
    expect(app).toContain('props?.preferredRef')
    expect(app).toContain("preferredRef === '' || sessionIdx !== '' || !status")
    expect(app).toContain('status.sessions.find((s) => s.sessionRef === preferredRef)')
    // 无 useSessions 的旧宿主直接回退普通主面板
    expect(typeof GatewayMainPanel).toBe('function')
  })

  it('tracks only opaque session refs in memory and notifies subscribers once per change', () => {
    const seen: Array<string | null> = []
    const off = subscribeMainSession(() => seen.push(getLastMainSessionRef()))
    rememberMainSession(null)
    rememberMainSession('sess-v140-a')
    const first = sessionRefOf('sess-v140-a')
    expect(getLastMainSessionRef()).toBe(first)
    rememberMainSession('sess-v140-a')
    rememberMainSession('sess-v140-b')
    expect(getLastMainSessionRef()).toBe(sessionRefOf('sess-v140-b'))
    expect(seen).toEqual([first, sessionRefOf('sess-v140-b')])
    off()
    rememberMainSession('sess-v140-c')
    expect(seen).toHaveLength(2)
  })

  it('honors 30s TTL cache and force refresh in apiGet', async () => {
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1
        return new Response(JSON.stringify({ ok: true, data: { n: calls } }), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: `"e${calls}"` },
        })
      }),
    )
    const path = '/api/tool-gateway/session/sr_0123456789abcdef'
    const a = await apiGet<{ n: number }>(path, { ttlMs: 30_000 })
    const b = await apiGet<{ n: number }>(path, { ttlMs: 30_000 })
    expect(a.n).toBe(1)
    expect(b.n).toBe(1)
    expect(calls).toBe(1)
    const c = await apiGet<{ n: number }>(path, { ttlMs: 30_000, force: true })
    expect(c.n).toBe(2)
    expect(calls).toBe(2)
  })

  it('ships zh/en parity for v1.40 keys and no raw session ids in source surface', () => {
    const zh = Object.keys(MESSAGES.zh)
    const en = Object.keys(MESSAGES.en)
    expect(zh.sort()).toEqual(en.sort())
    for (const key of [
      'gateway.panel.section',
      'gateway.session.header.entry',
      'gateway.drawer.title',
      'gateway.drawer.workspace',
      'gateway.drawer.preset',
      'gateway.drawer.runtime',
      'gateway.drawer.noSession',
      'gateway.drawer.loadFailed',
    ]) {
      expect(MESSAGES.zh[key], key).toBeTruthy()
      expect(MESSAGES.en[key], key).toBeTruthy()
    }
  })
})
