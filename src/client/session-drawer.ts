/**
 * v1.40：会话标题栏工具网关入口与「当前会话独立抽屉」。
 * 点击入口仅弹出当前会话的独立抽屉（portal 到 document.body），不切换主面板；
 * 默认继承当前会话 Agent 预设官方工具集，自定义为相对继承默认的增量。
 */
import { frag, h, useC, useE, useId, useR, useS, type ReactElement } from './react.js'
import { t } from './i18n/dict.js'
import { sessionRefOf } from '../shared/session-ref.js'
import { Badge, Drawer, GatewayIcon, ToastHost, type ToastMessage } from './ui.js'
import {
  SessionToolsetEditorView,
  useSessionToolsetEditor,
} from './pages/workspaces/session-toolsets.js'
import { rememberMainSession } from './session-tracker.js'
import { errorText } from './api.js'

function useLocalToast(): {
  toast: ToastMessage | null
  notify: (kind: ToastMessage['kind'], text: string) => void
  close: () => void
} {
  const [toast, setToast] = useS<ToastMessage | null>(null)
  const seq = useR(0)
  const timer = useR<ReturnType<typeof setTimeout> | null>(null)
  useE(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const close = useC((): void => setToast(null), [])
  const notify = useC((kind: ToastMessage['kind'], text: string): void => {
    seq.current += 1
    const id = seq.current
    setToast({ id, kind, text })
    if (timer.current) clearTimeout(timer.current)
    if (kind === 'success') {
      timer.current = setTimeout(() => {
        setToast((prev) => (prev && prev.id === id ? null : prev))
      }, 3000)
    }
  }, [])
  return { toast, notify, close }
}

function runtimeLabel(state: string | undefined): string {
  const key = `gateway.ws.sessions.runtime.${state ?? 'unseen'}`
  return t(key)
}

/** 抽屉正文：当前会话身份摘要 + 共享最小工具集编辑器。 */
export function SessionDrawerContent(props: {
  sessionId: string
  refVal: string
  notify: (kind: ToastMessage['kind'], text: string) => void
}): ReactElement {
  const editor = useSessionToolsetEditor(props.refVal, 0, props.notify)
  const d = editor.detail
  if (editor.error && !d) {
    return h(
      'div',
      { className: 'tg-banner', role: 'alert' },
      t('gateway.drawer.loadFailed', { code: editor.error }),
    )
  }
  if (!d) {
    return h(
      'div',
      { className: 'tg-muted', role: 'status' },
      t(editor.loading ? 'gateway.ws.sessions.loading' : 'gateway.drawer.emptyDetail'),
    )
  }
  const infoRow = (label: string, value: unknown): ReactElement =>
    h(
      'div',
      {
        style: {
          display: 'flex',
          gap: '8px',
          alignItems: 'center',
          flexWrap: 'wrap',
          marginBottom: '4px',
        },
      },
      h('span', { className: 'tg-muted' }, `${label}: `),
      value,
    )
  return h(
    'div',
    { 'data-session-drawer-ref': d.ref },
    h(
      'div',
      { style: { marginBottom: '8px' } },
      infoRow(
        t('gateway.drawer.workspace'),
        h(
          'span',
          null,
          d.workspaceTitle ?? t('gateway.drawer.unknownWorkspace'),
          d.workspaceIndex ? ` (${d.workspaceIndex})` : '',
        ),
      ),
      infoRow(
        t('gateway.drawer.preset'),
        h(
          'span',
          null,
          d.presetId ?? t('gateway.drawer.unknownPreset'),
          !d.presetKnown ? ` · ${t('gateway.ws.sessions.presetUnknown')}` : '',
        ),
      ),
      infoRow(
        t('gateway.drawer.runtime'),
        h(
          'span',
          null,
          d.runtime?.index ? `${d.runtime.index} · ` : '',
          runtimeLabel(d.runtime?.state),
        ),
      ),
      d.runtime?.ptcBypass
        ? h(
            Badge,
            { kind: 'warning', title: t('gateway.session.ptcBypassNote') },
            t('gateway.session.ptcBypass'),
          )
        : null,
    ),
    h(SessionToolsetEditorView, { editor }),
  )
}

/** 会话栏入口按钮 + 当前会话独立抽屉（受控于本地 open 状态）。 */
export function SessionHeaderGatewayEntry(props: Record<string, unknown>): ReactElement {
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
  const refVal = sessionRefOf(sessionId)
  const [open, setOpen] = useS(false)
  const titleId = useId('tg-session-drawer-title')
  const panelId = useId('tg-session-drawer')
  const { toast, notify, close } = useLocalToast()
  const portalFactory = props.useDocumentPortal
  const Portal = typeof portalFactory === 'function' ? (portalFactory as () => unknown)() : null

  useE(() => {
    setOpen(false)
  }, [sessionId])

  const onClose = useC((): void => setOpen(false), [])
  const onToggle = useC((): void => {
    // v1.43：仅在用户主动打开本会话抽屉时更新最近主会话，避免多会话标题栏同时挂载时互相覆盖。
    if (!open && sessionId) rememberMainSession(sessionId)
    setOpen((v) => !v)
  }, [open, sessionId])

  const trigger = h(
    'button',
    {
      type: 'button',
      className: 'tg-iconbtn tg-session-entry',
      'data-tool-gateway-header-entry': 'true',
      'aria-label': t('gateway.session.header.entry'),
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      'aria-controls': panelId,
      title: t('gateway.session.header.entry'),
      disabled: !refVal,
      onClick: onToggle,
    },
    h(GatewayIcon, { size: 16 }),
  )

  if (!open || !refVal) return trigger

  const drawer = h(
    'div',
    {
      id: panelId,
      className: 'tg-host-drawer-host',
      'data-tool-gateway': 'session-drawer',
    },
    h(
      Drawer,
      {
        title: `${t('gateway.drawer.title')} · ${t('gateway.ws.sessions.title')}`,
        onClose,
      },
      h(
        'div',
        { id: titleId, 'aria-live': 'polite' },
        h(SessionDrawerContent, { sessionId, refVal, notify }),
      ),
      h(ToastHost, { toast, onClose: close }),
    ),
  )
  const portal =
    typeof Portal === 'function' || (typeof Portal === 'object' && Portal !== null)
      ? h(Portal as never, null, drawer)
      : drawer
  return frag([trigger, portal])
}

/** 供主面板与测试使用：解析错误码的安全包装。 */
export function sessionDrawerErrorCode(err: unknown): string {
  return errorText(err).code
}
