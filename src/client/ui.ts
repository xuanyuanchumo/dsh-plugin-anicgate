/** 通用 UI 基元 + 宿主主题变量样式（仅 `--dsw-*` 变量 + 回退值，不硬编码散落色值）。 */
import {
  h,
  useE,
  useId,
  useR,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from './react.js'
import { t } from './i18n/dict.js'

export type BadgeKind = 'success' | 'warning' | 'danger' | 'muted' | 'info'

export function Badge(props: {
  kind?: BadgeKind
  title?: string
  children?: ReactNode
}): ReactElement {
  return h(
    'span',
    { className: `tg-badge tg-badge--${props.kind ?? 'muted'}`, title: props.title },
    props.children,
  )
}

export function Button(props: {
  variant?: 'default' | 'primary' | 'danger' | 'ghost'
  disabled?: boolean
  onClick?: () => void
  title?: string
  ariaLabel?: string
  type?: 'button' | 'submit'
  children?: ReactNode
}): ReactElement {
  return h(
    'button',
    {
      type: props.type ?? 'button',
      className: `tg-btn tg-btn--${props.variant ?? 'default'}`,
      disabled: props.disabled,
      title: props.title,
      'aria-label': props.ariaLabel,
      onClick: props.disabled ? undefined : props.onClick,
    },
    props.children,
  )
}

export function Card(props: {
  title?: string
  actions?: ReactNode
  className?: string
  children?: ReactNode
}): ReactElement {
  return h(
    'section',
    { className: `tg-card${props.className ? ` ${props.className}` : ''}` },
    props.title !== undefined
      ? h(
          'div',
          { className: 'tg-card-head' },
          h('h3', { className: 'tg-card-title' }, props.title),
          props.actions ? h('div', { className: 'tg-card-actions' }, props.actions) : null,
        )
      : null,
    props.children,
  )
}

export function Empty(props: { text: string; children?: ReactNode }): ReactElement {
  return h(
    'div',
    { className: 'tg-empty' },
    h('p', { className: 'tg-empty-text' }, props.text),
    props.children ?? null,
  )
}

export function ErrorBox(props: {
  code: string
  status?: number
  onRetry?: () => void
}): ReactElement {
  return h(
    'div',
    { className: 'tg-error', role: 'alert' },
    h('span', null, t('gateway.error.code', { code: props.code })),
    props.onRetry
      ? h(Button, { variant: 'ghost', onClick: props.onRetry }, t('gateway.error.retry'))
      : null,
  )
}

export function Skeleton(props: { cards?: number }): ReactElement {
  const n = props.cards ?? 3
  const items: ReactElement[] = []
  for (let i = 0; i < n; i += 1)
    items.push(h('div', { key: `sk-${i}`, className: 'tg-skeleton tg-card' }))
  return h(
    'div',
    { className: 'tg-grid', 'aria-busy': 'true', 'aria-label': t('gateway.loading') },
    items,
  )
}

export function ProgressBar(props: {
  value: number
  max: number
  warn?: boolean
  label?: string
}): ReactElement {
  const max = props.max > 0 ? props.max : 1
  const ratio = Math.max(0, Math.min(1, props.value / max))
  const pct = Math.round(ratio * 100)
  return h(
    'div',
    {
      className: 'tg-progress',
      role: 'progressbar',
      'aria-valuemin': 0,
      'aria-valuemax': max,
      'aria-valuenow': props.value,
      'aria-label': props.label ?? 'progress',
    },
    h('div', {
      className: `tg-progress-fill${props.warn || ratio >= 0.8 ? ' tg-progress-fill--warn' : ''}`,
      style: { width: `${pct}%` } as CSSProperties,
    }),
  )
}

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** v1.9：Modal / Drawer 共用焦点陷阱、Escape 关闭与关闭后焦点恢复（供 NVDA/VoiceOver 语义一致）。 */
function useDialogFocus(ref: { current: HTMLElement | null }, onClose: () => void): void {
  const closeRef = useR(onClose)
  closeRef.current = onClose
  useE(() => {
    const previous =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
    const node = ref.current
    const focusables = (): HTMLElement[] => {
      if (!node) return []
      return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
      )
    }
    const first = focusables()[0]
    if (first) first.focus()
    else if (node) node.focus()
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        closeRef.current()
        return
      }
      if (ev.key !== 'Tab') return
      const list = focusables()
      if (list.length === 0) {
        ev.preventDefault()
        node?.focus()
        return
      }
      const firstEl = list[0] as HTMLElement
      const lastEl = list[list.length - 1] as HTMLElement
      const active = document.activeElement
      const inside = !!node && active instanceof Node && node.contains(active)
      if (!inside) {
        ev.preventDefault()
        ;(ev.shiftKey ? lastEl : firstEl).focus()
        return
      }
      if (ev.shiftKey && (active === firstEl || active === node)) {
        ev.preventDefault()
        lastEl.focus()
      } else if (!ev.shiftKey && active === lastEl) {
        ev.preventDefault()
        firstEl.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [])
}

export function Modal(props: {
  title: string
  onClose: () => void
  children?: ReactNode
  footer?: ReactNode
}): ReactElement {
  const ref = useR<HTMLDivElement | null>(null)
  const titleId = useId('tg-modal')
  useDialogFocus(ref, props.onClose)
  return h(
    'div',
    {
      className: 'tg-overlay',
      onMouseDown: (ev: { target: unknown; currentTarget: unknown }) => {
        if (ev.target === ev.currentTarget) props.onClose()
      },
    },
    h(
      'div',
      {
        className: 'tg-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': props.title,
        'aria-labelledby': titleId,
        ref,
        tabIndex: -1,
      },
      h(
        'div',
        { className: 'tg-modal-head' },
        h('h3', { className: 'tg-modal-title', id: titleId }, props.title),
        h(
          'button',
          {
            type: 'button',
            className: 'tg-iconbtn',
            'aria-label': t('gateway.action.close'),
            onClick: props.onClose,
          },
          '×',
        ),
      ),
      h('div', { className: 'tg-modal-body' }, props.children),
      props.footer ? h('div', { className: 'tg-modal-foot' }, props.footer) : null,
    ),
  )
}

export function ConfirmModal(props: {
  title?: string
  message: string
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}): ReactElement {
  // 默认焦点在“取消”：footer 中把取消放在前面并 autoFocus 不可靠（自定义元素），用 ref 聚焦。
  const cancelRef = useR<HTMLButtonElement | null>(null)
  useE(() => {
    cancelRef.current?.focus()
  }, [])
  return h(
    Modal,
    {
      title: props.title ?? t('gateway.action.confirm'),
      onClose: props.onCancel,
      footer: [
        h(
          'button',
          {
            key: 'cancel',
            type: 'button',
            ref: cancelRef,
            className: 'tg-btn tg-btn--default',
            onClick: props.onCancel,
          },
          t('gateway.action.cancel'),
        ),
        h(
          'button',
          {
            key: 'ok',
            type: 'button',
            className: `tg-btn tg-btn--${props.danger ? 'danger' : 'primary'}`,
            onClick: props.onConfirm,
          },
          props.confirmLabel ?? t('gateway.action.confirm'),
        ),
      ],
    },
    h('p', { className: 'tg-modal-message' }, props.message),
  )
}

export interface ToastMessage {
  id: number
  kind: 'success' | 'error' | 'info'
  text: string
}

export function ToastHost(props: {
  toast: ToastMessage | null
  onClose: () => void
}): ReactElement {
  return h(
    'div',
    { className: 'tg-toast-host', 'aria-live': 'polite', 'aria-atomic': 'true' },
    props.toast
      ? h(
          'div',
          {
            key: props.toast.id,
            className: `tg-toast tg-toast--${props.toast.kind}`,
            role: props.toast.kind === 'error' ? 'alert' : 'status',
          },
          h('span', { className: 'tg-toast-text' }, props.toast.text),
          h(
            'button',
            {
              type: 'button',
              className: 'tg-iconbtn',
              'aria-label': t('gateway.action.close'),
              onClick: props.onClose,
            },
            '×',
          ),
        )
      : null,
  )
}

export function Drawer(props: {
  title: string
  onClose: () => void
  children?: ReactNode
}): ReactElement {
  const ref = useR<HTMLDivElement | null>(null)
  const titleId = useId('tg-drawer')
  useDialogFocus(ref, props.onClose)
  return h(
    'div',
    {
      className: 'tg-drawer-overlay',
      onMouseDown: (ev: { target: unknown; currentTarget: unknown }) => {
        if (ev.target === ev.currentTarget) props.onClose()
      },
    },
    h(
      'aside',
      {
        className: 'tg-drawer',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': props.title,
        'aria-labelledby': titleId,
        ref,
        tabIndex: -1,
      },
      h(
        'div',
        { className: 'tg-drawer-head' },
        h('h3', { className: 'tg-drawer-title', id: titleId }, props.title),
        h(
          'button',
          {
            type: 'button',
            className: 'tg-iconbtn',
            'aria-label': t('gateway.action.close'),
            onClick: props.onClose,
          },
          '×',
        ),
      ),
      h('div', { className: 'tg-drawer-body' }, props.children),
    ),
  )
}

const STYLE_ID = 'dsh-plugin-anicgate-panel-style'

const CSS = `
.tg-root { width: 100%; min-width: 0; color: var(--dsw-text-1, #1f2328); font-size: 14px; line-height: 1.5; max-width: 1200px; margin: 0 auto; padding: 16px 24px 88px; box-sizing: border-box; }
.tg-root *, .tg-overlay *, .tg-drawer-overlay * { box-sizing: border-box; }
.tg-header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.tg-title { font-size: 20px; font-weight: 600; margin: 0 8px 0 0; }
.tg-subtitle { color: var(--dsw-text-3, #6e7781); font-size: 12px; margin-right: 8px; }
.tg-spacer { flex: 1 1 auto; }
.tg-select, .tg-input, .tg-textarea { background: var(--dsw-surface-1, #fff); color: var(--dsw-text-1, #1f2328); border: 1px solid var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-m, 8px); padding: 4px 8px; font: inherit; }
.tg-input:focus-visible, .tg-select:focus-visible, .tg-btn:focus-visible, .tg-tab:focus-visible, .tg-iconbtn:focus-visible, .tg-row:focus-visible, .tg-group:focus-visible, .tg-ws-pill:focus-visible, .tg-seg-btn:focus-visible, .tg-scope summary:focus-visible { outline: 2px solid var(--dsw-color-accent, #0969da); outline-offset: 1px; }
.tg-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.tg-inline-note { font-size: 12px; color: var(--dsw-text-3, #6e7781); margin: 4px 0 0; }
.tg-card { background: var(--dsw-surface-1, #fff); color: var(--dsw-text-1, #1f2328); border: 1px solid var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-m, 8px); padding: 12px 16px; margin-bottom: 12px; }
.tg-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.tg-card-title { font-size: 16px; font-weight: 600; margin: 0; }
.tg-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
.tg-kv { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; font-size: 13px; }
.tg-kv-k { color: var(--dsw-text-3, #6e7781); }
.tg-kv-v { font-variant-numeric: tabular-nums; text-align: right; }
.tg-badge { display: inline-flex; align-items: center; gap: 2px; padding: 1px 8px; border-radius: 999px; font-size: 12px; border: 1px solid currentColor; white-space: nowrap; }
.tg-badge--success { color: var(--dsw-color-success, #1a7f37); }
.tg-badge--warning { color: var(--dsw-color-warning, #9a6700); }
.tg-badge--danger { color: var(--dsw-color-danger, #cf222e); }
.tg-badge--muted { color: var(--dsw-text-3, #6e7781); }
.tg-badge--info { color: var(--dsw-color-accent, #0969da); }
.tg-btn { border: 1px solid var(--dsw-border-1, #d0d7de); background: var(--dsw-surface-1, #fff); color: var(--dsw-text-1, #1f2328); border-radius: var(--dsw-radius-s, 6px); padding: 4px 12px; font: inherit; font-size: 13px; cursor: pointer; }
.tg-btn:hover:not(:disabled) { background: var(--dsw-surface-2, #f6f8fa); }
.tg-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.tg-btn--primary { background: var(--dsw-color-accent, #0969da); border-color: var(--dsw-color-accent, #0969da); color: var(--dsw-text-on-accent, #fff); }
.tg-btn--primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--dsw-color-accent, #0969da); }
.tg-btn--danger { color: var(--dsw-color-danger, #cf222e); border-color: var(--dsw-color-danger, #cf222e); }
.tg-btn--ghost { border-color: transparent; background: transparent; }
.tg-iconbtn { border: none; background: transparent; color: inherit; font-size: 18px; line-height: 1; cursor: pointer; padding: 2px 6px; border-radius: var(--dsw-radius-s, 6px); }
.tg-banner { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: var(--dsw-radius-m, 8px); border: 1px solid var(--dsw-color-warning, #9a6700); color: var(--dsw-color-warning, #9a6700); margin-bottom: 12px; background: var(--dsw-surface-1, #fff); }
.tg-banner--danger { border-color: var(--dsw-color-danger, #cf222e); color: var(--dsw-color-danger, #cf222e); }
.tg-banner--info { border-color: var(--dsw-border-1, #d0d7de); color: var(--dsw-text-2, #57606a); }
.tg-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--dsw-border-1, #d0d7de); margin-bottom: 12px; }
.tg-tab { border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-text-2, #57606a); padding: 6px 12px; font: inherit; cursor: pointer; border-radius: var(--dsw-radius-s, 6px) var(--dsw-radius-s, 6px) 0 0; }
.tg-tab[aria-selected="true"] { color: var(--dsw-text-1, #1f2328); border-bottom-color: var(--dsw-color-accent, #0969da); font-weight: 600; }
.tg-empty { padding: 24px; text-align: center; color: var(--dsw-text-3, #6e7781); border: 1px dashed var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-m, 8px); }
.tg-error { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--dsw-color-danger, #cf222e); color: var(--dsw-color-danger, #cf222e); border-radius: var(--dsw-radius-m, 8px); margin-bottom: 12px; }
.tg-skeleton { height: 96px; background: linear-gradient(90deg, var(--dsw-surface-2, #f6f8fa), var(--dsw-surface-1, #fff), var(--dsw-surface-2, #f6f8fa)); background-size: 200% 100%; animation: tg-shimmer 1.4s infinite; }
@keyframes tg-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
.tg-progress { height: 8px; border-radius: 999px; background: var(--dsw-surface-2, #f6f8fa); border: 1px solid var(--dsw-border-1, #d0d7de); overflow: hidden; }
.tg-progress-fill { height: 100%; background: var(--dsw-color-success, #1a7f37); transition: width 0.2s ease; }
.tg-progress-fill--warn { background: var(--dsw-color-warning, #9a6700); }
.tg-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tg-table th, .tg-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--dsw-border-1, #d0d7de); vertical-align: top; }
.tg-table th { color: var(--dsw-text-3, #6e7781); font-weight: 500; white-space: nowrap; }
.tg-table-wrap { overflow-x: auto; }
.tg-row-actions { display: flex; flex-wrap: wrap; gap: 4px; }
.tg-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
.tg-overlay, .tg-drawer-overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.35); z-index: 1000; display: flex; align-items: center; justify-content: center; }
.tg-drawer-overlay { justify-content: flex-end; align-items: stretch; }
.tg-modal { background: var(--dsw-surface-1, #fff); color: var(--dsw-text-1, #1f2328); border: 1px solid var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-m, 8px); width: min(520px, 92vw); max-height: 86vh; display: flex; flex-direction: column; box-shadow: 0 8px 32px rgba(0,0,0,0.2); }
.tg-modal-head, .tg-drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid var(--dsw-border-1, #d0d7de); }
.tg-modal-title, .tg-drawer-title { margin: 0; font-size: 16px; }
.tg-modal-body, .tg-drawer-body { padding: 12px 16px; overflow-y: auto; flex: 1 1 auto; }
.tg-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--dsw-border-1, #d0d7de); }
.tg-drawer { background: var(--dsw-surface-1, #fff); color: var(--dsw-text-1, #1f2328); width: min(440px, 94vw); display: flex; flex-direction: column; border-left: 1px solid var(--dsw-border-1, #d0d7de); box-shadow: -8px 0 24px rgba(0,0,0,0.18); }
.tg-toast-host { position: fixed; right: 16px; bottom: 16px; z-index: 1100; display: flex; flex-direction: column; gap: 8px; }
.tg-toast { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: var(--dsw-radius-m, 8px); border: 1px solid var(--dsw-border-1, #d0d7de); background: var(--dsw-surface-1, #fff); box-shadow: 0 4px 16px rgba(0,0,0,0.16); max-width: 420px; }
.tg-toast--success { border-color: var(--dsw-color-success, #1a7f37); color: var(--dsw-color-success, #1a7f37); }
.tg-toast--error { border-color: var(--dsw-color-danger, #cf222e); color: var(--dsw-color-danger, #cf222e); }
.tg-tabs-wrap { position: relative; }
.tg-ws-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
.tg-ws-pill { cursor: pointer; border: 1px solid var(--dsw-border-1, #d0d7de); background: var(--dsw-surface-1, #fff); color: var(--dsw-text-1, #1f2328); border-radius: 999px; padding: 2px 10px; font-size: 12px; display: inline-flex; align-items: center; gap: 4px; }
.tg-ws-pill[aria-pressed="true"] { border-color: var(--dsw-color-accent, #0969da); color: var(--dsw-color-accent, #0969da); font-weight: 600; }
.tg-scope { border: 1px solid var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-m, 8px); padding: 8px 12px; margin-bottom: 12px; }
.tg-scope summary { cursor: pointer; font-weight: 500; }
.tg-scope-group { margin-top: 8px; }
.tg-scope-group-title { font-size: 12px; color: var(--dsw-text-3, #6e7781); margin-bottom: 4px; }
.tg-chips { display: flex; flex-wrap: wrap; gap: 4px 10px; }
.tg-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; }
.tg-vlist { border: 1px solid var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-m, 8px); overflow: auto; max-height: 480px; background: var(--dsw-surface-1, #fff); }
.tg-vlist-inner { position: relative; width: 100%; }
.tg-vrow { position: absolute; left: 0; right: 0; height: 36px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-bottom: 1px solid var(--dsw-border-1, #d0d7de); font-size: 13px; }
.tg-vrow--group { background: var(--dsw-surface-2, #f6f8fa); font-weight: 600; gap: 6px; }
.tg-vrow--out { opacity: 0.62; }
.tg-vrow-name { flex: 1 1 160px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tg-vrow-tags { flex: 0 1 140px; color: var(--dsw-text-3, #6e7781); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tg-vrow-tokens { flex: 0 0 64px; text-align: right; font-variant-numeric: tabular-nums; color: var(--dsw-text-3, #6e7781); font-size: 12px; }
.tg-vrow-seg { flex: 0 0 auto; display: inline-flex; border: 1px solid var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-s, 6px); overflow: hidden; }
.tg-seg-btn { border: none; background: transparent; color: var(--dsw-text-2, #57606a); padding: 2px 8px; font-size: 12px; cursor: pointer; font-family: inherit; }
.tg-seg-btn + .tg-seg-btn { border-left: 1px solid var(--dsw-border-1, #d0d7de); }
.tg-seg-btn[aria-checked="true"] { background: var(--dsw-surface-2, #f6f8fa); color: var(--dsw-text-1, #1f2328); font-weight: 600; }
.tg-seg-btn[aria-checked="true"][data-state="pinned"] { color: var(--dsw-color-accent, #0969da); }
.tg-seg-btn[aria-checked="true"][data-state="denied"] { color: var(--dsw-color-danger, #cf222e); }
.tg-savebar { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; background: var(--dsw-surface-1, #fff); border: 1px solid var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-m, 8px); box-shadow: 0 -2px 12px rgba(0,0,0,0.12); margin-top: 8px; z-index: 5; }
.tg-savebar-hint { font-size: 12px; color: var(--dsw-text-3, #6e7781); flex: 1 1 240px; }
.tg-muted { color: var(--dsw-text-3, #6e7781); font-size: 12px; }
.tg-pre { white-space: pre-wrap; word-break: break-word; font-size: 12px; background: var(--dsw-surface-2, #f6f8fa); border: 1px solid var(--dsw-border-1, #d0d7de); border-radius: var(--dsw-radius-s, 6px); padding: 8px; margin: 4px 0; max-height: 260px; overflow: auto; }
.tg-list { margin: 4px 0; padding-left: 18px; font-size: 13px; }
.tg-section-title { font-size: 13px; font-weight: 600; margin: 10px 0 4px; }
.tg-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 8px 16px; }
.tg-field { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.tg-field-label { color: var(--dsw-text-2, #57606a); }
.tg-diff-add { color: var(--dsw-color-success, #1a7f37); }
.tg-diff-del { color: var(--dsw-color-danger, #cf222e); }
.tg-btn:focus-visible, .tg-ws-pill:focus-visible, .tg-seg-btn:focus-visible, .tg-input:focus-visible, .tg-select:focus-visible, .tg-vrow:focus-visible, .tg-chip input:focus-visible { outline: 2px solid var(--dsw-color-accent, #0969da); outline-offset: 1px; }
@media (prefers-reduced-motion: reduce) { .tg-progress-fill, .tg-skeleton { transition: none; animation: none; } }
@media (max-width: 720px) {
  .tg-root { padding: 12px 12px 96px; }
  .tg-vrow-tags { display: none; }
  .tg-form-grid { grid-template-columns: 1fr; }
  .tg-card { padding: 10px 12px; }
  .tg-title { font-size: 18px; }
  .tg-savebar { padding: 8px; }
}
@media (max-width: 480px) {
  .tg-header { gap: 6px; }
  .tg-session-select, .tg-select { max-width: 100%; }
  .tg-vrow-tokens { display: none; }
  .tg-modal { width: 96vw; }
  .tg-toast-host { left: 8px; right: 8px; bottom: 8px; }
  .tg-toast { max-width: none; }
}
`

/** v1.10：按 style 元素引用计数，多个挂载点或重复 cleanup 不会误删全局样式。 */
const styleRefs = new WeakMap<HTMLStyleElement, number>()

/** 注入面板样式（幂等）；返回幂等清理函数（宿主卸载时释放本引用）。 */
export function ensureStyles(): () => void {
  if (typeof document === 'undefined') return () => undefined
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = CSS
    document.head.appendChild(style)
  }
  const el = style
  styleRefs.set(el, (styleRefs.get(el) ?? 0) + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    const next = (styleRefs.get(el) ?? 1) - 1
    if (next > 0) {
      styleRefs.set(el, next)
      return
    }
    styleRefs.delete(el)
    try {
      el.remove()
    } catch {
      // ignore
    }
  }
}

/** 侧栏图标（内联 SVG，currentColor，≤2KB）。 */
export function GatewayIcon(props: { size?: number }): ReactElement {
  const size = props.size ?? 16
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    h('path', { key: 'p1', d: 'M4 7h10M4 12h6M4 17h16' }),
    h('circle', { key: 'c1', cx: 18, cy: 7, r: 2.5 }),
    h('circle', { key: 'c2', cx: 15, cy: 12, r: 2.5 }),
  )
}
