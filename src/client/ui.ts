/** 通用 UI 基元 + 宿主主题语义 token 样式（由 client.js 的 meta.stylesheets 安装，不手工写 DOM 样式）。 */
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
import { PAGE_SIZES, normalizePageSize, pageWindow } from './pagination.js'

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

/** v1.15：统一分页条（页码窗口 + 首末页 + 每页条数），用于工具池 / 审计等长列表。 */
export function Pagination(props: {
  page: number
  pageCount: number
  total: number
  pageSize: number
  onPageChange: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  pageSizes?: readonly number[]
  /** v1.17：覆盖默认的“from-to/total”摘要（如按插件分组分页时显示分组数与工具数）。 */
  summary?: string
  disabled?: boolean
}): ReactElement | null {
  if (props.total <= 0) return null
  const size = normalizePageSize(props.pageSize)
  const pageCount = Math.max(1, Math.trunc(props.pageCount))
  const page = Math.min(pageCount, Math.max(1, Math.trunc(props.page)))
  const from = (page - 1) * size + 1
  const to = Math.min(props.total, page * size)
  const go = (target: number): void => {
    const next = Math.min(pageCount, Math.max(1, Math.trunc(target)))
    if (props.disabled || next === page) return
    props.onPageChange(next)
  }
  const pages = pageWindow(page, pageCount)
  const sizes = props.pageSizes && props.pageSizes.length > 0 ? props.pageSizes : PAGE_SIZES
  const stepButton = (
    key: string,
    label: string,
    glyph: string,
    target: number,
    disabled: boolean,
  ): ReactElement =>
    h(
      'button',
      {
        key,
        type: 'button',
        className: 'tg-btn tg-btn--default tg-pager-btn',
        'aria-label': label,
        title: label,
        disabled: props.disabled || disabled,
        onClick: () => go(target),
      },
      glyph,
    )
  return h(
    'nav',
    { className: 'tg-pager', 'aria-label': t('gateway.pagination.label') },
    h(
      'span',
      { className: 'tg-pager-info' },
      props.summary ??
        t('gateway.pagination.summary', {
          from,
          to,
          total: props.total,
          page,
          pages: pageCount,
        }),
    ),
    h(
      'div',
      { className: 'tg-pager-controls' },
      props.onPageSizeChange
        ? h(
            'label',
            { className: 'tg-pager-size' },
            h('span', { className: 'tg-pager-size-label' }, t('gateway.pagination.pageSize')),
            h(
              'select',
              {
                className: 'tg-select tg-pager-select',
                'aria-label': t('gateway.pagination.pageSize'),
                value: String(size),
                onChange: (ev: { target: { value: string } }) => {
                  const next = normalizePageSize(Number(ev.target.value))
                  if (next !== size) props.onPageSizeChange?.(next)
                },
              },
              sizes.map((n) =>
                h(
                  'option',
                  { key: String(n), value: String(n) },
                  t('gateway.pagination.sizeOption', { n }),
                ),
              ),
            ),
          )
        : null,
      h(
        'div',
        { className: 'tg-pager-pages' },
        stepButton('first', t('gateway.pagination.first'), '«', 1, page <= 1),
        stepButton('prev', t('gateway.pagination.prev'), '‹', page - 1, page <= 1),
        pages.map((p) =>
          h(
            'button',
            {
              key: `p-${p}`,
              type: 'button',
              className: `tg-btn tg-pager-btn${p === page ? ' tg-pager-btn--current' : ' tg-btn--default'}`,
              'aria-label': t('gateway.pagination.pageAria', { page: p }),
              'aria-current': p === page ? 'page' : undefined,
              disabled: props.disabled,
              onClick: () => go(p),
            },
            String(p),
          ),
        ),
        stepButton('next', t('gateway.pagination.next'), '›', page + 1, page >= pageCount),
        stepButton('last', t('gateway.pagination.last'), '»', pageCount, page >= pageCount),
      ),
    ),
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

/**
 * 面板样式：仅使用宿主 0.3 官方语义 token（`--dsw-alias-*` / `--dsw-radius-*` / `--dsw-elevation-*`），
 * 不写死色值；中性描边 0.5px、状态描边 1px、hover 包在 `@media (hover: hover)`、胶囊配对 corner-shape: round。
 * 由 ModuleLoader `meta.stylesheets` 安装，随插件卸载/更新自动替换，不再手工创建 <style> 元素。
 */
export const PANEL_CSS = `
.tg-root { width: 100%; min-width: 0; max-width: 1200px; margin: 0 auto; padding: 16px 24px 88px; box-sizing: border-box; flex: 1 1 auto; align-self: stretch; height: 100%; max-height: 100%; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; scrollbar-gutter: stable; scrollbar-width: thin; color: var(--dsw-alias-label-primary, CanvasText); font-size: 14px; line-height: 1.5; }
.tg-root *, .tg-overlay *, .tg-drawer-overlay * { box-sizing: border-box; }
.tg-header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.tg-title { font-size: 20px; line-height: 28px; font-weight: 600; margin: 0 8px 0 0; }
.tg-subtitle { color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; margin-right: 8px; }
.tg-spacer { flex: 1 1 auto; }
.tg-select, .tg-input, .tg-textarea { background: var(--dsw-alias-bg-layer-1, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-md, 12px); padding: 6px 10px; font: inherit; min-height: 32px; max-width: 100%; }
.tg-textarea { min-height: 80px; resize: vertical; }
.tg-input--invalid { border-color: var(--dsw-alias-state-error-primary); border-width: 1px; }
.tg-input:focus-visible, .tg-select:focus-visible, .tg-textarea:focus-visible, .tg-btn:focus-visible, .tg-tab:focus-visible, .tg-iconbtn:focus-visible, .tg-row:focus-visible, .tg-group:focus-visible, .tg-ws-pill:focus-visible, .tg-seg-btn:focus-visible, .tg-scope summary:focus-visible, .tg-vrow:focus-visible, .tg-chip input:focus-visible, .tg-table-wrap:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.tg-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.tg-inline-note { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); margin: 4px 0 0; }
.tg-card { background: var(--dsw-alias-card-fill, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border: 0.5px solid var(--dsw-alias-border-l4, GrayText); border-radius: var(--dsw-radius-xl, 20px); padding: 14px 16px; margin-bottom: 12px; }
.tg-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.tg-card-title { font-size: 16px; line-height: 24px; font-weight: 600; margin: 0; }
.tg-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
.tg-kv { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; font-size: 13px; line-height: 20px; }
.tg-kv-k { color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-kv-v { font-variant-numeric: tabular-nums; text-align: right; min-width: 0; overflow-wrap: anywhere; }
.tg-diag-metrics { display: flex; flex-wrap: wrap; gap: 6px; }
.tg-diag-metric { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: var(--dsw-radius-sm, 8px); background: var(--dsw-alias-bg-layer-1, Canvas); border: 0.5px solid var(--dsw-alias-border-l3, GrayText); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; max-width: 100%; }
.tg-badge { display: inline-flex; align-items: center; gap: 2px; padding: 1px 8px; border-radius: 999px; corner-shape: round; font-size: 12px; line-height: 18px; border: 1px solid currentColor; white-space: normal; overflow-wrap: anywhere; text-align: left; max-width: 100%; }
.tg-badge--success { color: var(--dsw-alias-state-success-primary); }
.tg-badge--warning { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); }
.tg-badge--danger { color: var(--dsw-alias-state-error-primary); }
.tg-badge--muted { color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-badge--info { color: var(--dsw-alias-state-business-primary); }
.tg-btn { border: 0.5px solid var(--dsw-alias-border-l3, GrayText); background: var(--dsw-alias-button-elevated-fill, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border-radius: var(--dsw-radius-md, 12px); padding: 5px 12px; font: inherit; font-size: 13px; line-height: 20px; cursor: pointer; }
.tg-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.tg-btn--primary { background: var(--dsw-alias-button-primary-fill, AccentColor); border-color: var(--dsw-alias-button-primary-fill, AccentColor); color: var(--dsw-alias-label-on-color, AccentColorText); }
.tg-btn--danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); border-width: 1px; }
.tg-btn--ghost { border-color: transparent; background: transparent; }
.tg-iconbtn { border: none; background: transparent; color: inherit; font-size: 18px; line-height: 18px; cursor: pointer; padding: 4px 6px; border-radius: var(--dsw-radius-sm, 8px); }
.tg-banner { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: var(--dsw-radius-md, 12px); border: 1px solid var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); margin-bottom: 12px; background: var(--dsw-alias-bg-layer-1, Canvas); }
.tg-banner--danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.tg-banner--info { border: 0.5px solid var(--dsw-alias-border-l3, GrayText); color: var(--dsw-alias-label-secondary, GrayText); }
.tg-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 0.5px solid var(--dsw-alias-border-l3, GrayText); margin-bottom: 12px; }
.tg-tab { border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary, GrayText); padding: 7px 12px; font: inherit; font-size: 14px; line-height: 20px; cursor: pointer; border-radius: var(--dsw-radius-md, 12px) var(--dsw-radius-md, 12px) 0 0; }
.tg-tab[aria-selected="true"] { color: var(--dsw-alias-label-primary, CanvasText); border-bottom-color: var(--dsw-alias-state-business-primary); font-weight: 600; }
.tg-empty { padding: 24px; text-align: center; color: var(--dsw-alias-label-tertiary, GrayText); border: 1px dashed var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); }
.tg-error { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); border-radius: var(--dsw-radius-md, 12px); margin-bottom: 12px; }
.tg-skeleton { height: 96px; border-radius: var(--dsw-radius-lg, 16px); background: var(--dsw-alias-bg-skeleton); animation: tg-pulse 1.4s ease-in-out infinite; }
@keyframes tg-pulse { from { opacity: 1; } to { opacity: 0.55; } }
.tg-progress { height: 8px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-bg-skeleton); overflow: hidden; }
.tg-progress-fill { height: 100%; background: var(--dsw-alias-state-success-primary); transition: width 0.2s ease; }
.tg-progress-fill--warn { background: var(--dsw-alias-state-warn-primary); }
.tg-table { width: 100%; min-width: 720px; border-collapse: collapse; font-size: 13px; line-height: 20px; }
.tg-table th, .tg-table td { text-align: left; padding: 6px 8px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, GrayText); vertical-align: top; }
.tg-table th { color: var(--dsw-alias-label-tertiary, GrayText); font-weight: 500; white-space: nowrap; }
.tg-table td { overflow-wrap: break-word; }
.tg-cell-wrap { overflow-wrap: anywhere; word-break: break-word; }
.tg-table-wrap { overflow-x: auto; max-width: 100%; overscroll-behavior-x: contain; }
.tg-pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin-top: 10px; padding-top: 8px; border-top: 0.5px solid var(--dsw-alias-border-l2, GrayText); }
.tg-pager-info { color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.tg-pager-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tg-pager-size { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; }
.tg-pager-select { min-height: 28px; padding: 2px 6px; font-size: 12px; line-height: 18px; border-radius: var(--dsw-radius-sm, 8px); }
.tg-pager-pages { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.tg-pager-btn { min-width: 28px; justify-content: center; padding: 3px 8px; font-variant-numeric: tabular-nums; }
.tg-pager-btn--current { background: var(--dsw-alias-interactive-bg-active); border-color: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-primary, CanvasText); font-weight: 600; }
.tg-row-actions { display: flex; flex-wrap: wrap; gap: 4px; }
.tg-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
.tg-overlay, .tg-drawer-overlay { position: fixed; inset: 0; background: var(--dsw-alias-bg-mask-1); z-index: 1000; display: flex; align-items: center; justify-content: center; }
.tg-drawer-overlay { justify-content: flex-end; align-items: stretch; }
.tg-modal { background: var(--dsw-alias-bg-layer-2, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border: 0; border-radius: var(--dsw-radius-panel, 28px); width: min(520px, 92vw); max-height: 86vh; display: flex; flex-direction: column; box-shadow: var(--dsw-elevation-panel, 0 8px 32px rgba(0, 0, 0, 0.2)); }
.tg-modal-head, .tg-drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, GrayText); }
.tg-modal-title, .tg-drawer-title { margin: 0; font-size: 16px; line-height: 24px; }
.tg-modal-body, .tg-drawer-body { padding: 12px 16px; overflow-y: auto; flex: 1 1 auto; }
.tg-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 0.5px solid var(--dsw-alias-border-l2, GrayText); }
.tg-drawer { background: var(--dsw-alias-bg-layer-2, Canvas); color: var(--dsw-alias-label-primary, CanvasText); width: min(440px, 94vw); display: flex; flex-direction: column; border-left: 0.5px solid var(--dsw-alias-border-l2, GrayText); border-radius: var(--dsw-radius-panel, 28px) 0 0 var(--dsw-radius-panel, 28px); box-shadow: var(--dsw-elevation-prominent, -8px 0 24px rgba(0, 0, 0, 0.18)); }
.tg-toast-host { position: fixed; right: 16px; bottom: 16px; z-index: 1100; display: flex; flex-direction: column; gap: 8px; }
.tg-toast { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: var(--dsw-radius-lg, 16px); border: 0; background: var(--dsw-alias-toast-bg, CanvasText); color: var(--dsw-alias-toast-label, Canvas); box-shadow: var(--dsw-elevation-panel, 0 4px 16px rgba(0, 0, 0, 0.16)); max-width: 420px; }
.tg-toast--success { border-left: 3px solid var(--dsw-alias-state-success-primary); }
.tg-toast--error { border-left: 3px solid var(--dsw-alias-state-error-primary); }
.tg-tabs-wrap { position: relative; }
.tg-ws-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
.tg-ws-pill { cursor: pointer; border: 0.5px solid var(--dsw-alias-border-l3, GrayText); background: var(--dsw-alias-bg-layer-1, Canvas); color: var(--dsw-alias-label-primary, CanvasText); border-radius: 999px; corner-shape: round; padding: 3px 10px; font-size: 12px; line-height: 18px; display: inline-flex; align-items: center; gap: 4px; }
.tg-ws-pill[aria-pressed="true"] { border-color: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-state-business-primary); font-weight: 600; }
.tg-scope { border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); padding: 10px 14px; margin-bottom: 12px; }
.tg-scope summary { cursor: pointer; font-weight: 500; }
.tg-scope-group { margin-top: 8px; }
.tg-scope-group-title { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); margin-bottom: 4px; }
.tg-chips { display: flex; flex-wrap: wrap; gap: 4px 10px; }
.tg-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; line-height: 18px; }
.tg-vlist { border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); overflow: auto; max-height: 480px; background: var(--dsw-alias-bg-layer-1, Canvas); }
.tg-vlist-inner { position: relative; width: 100%; }
.tg-vrow { position: absolute; left: 0; right: 0; height: 36px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-bottom: 0.5px solid var(--dsw-alias-border-l2, GrayText); font-size: 13px; line-height: 20px; }
.tg-vrow--group { background: var(--dsw-alias-bg-layer-2, Canvas); font-weight: 600; gap: 6px; }
.tg-vrow--out { opacity: 0.62; }
.tg-vrow-name { flex: 1 1 160px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tg-vrow-tags { flex: 0 1 140px; color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tg-vrow-tokens { flex: 0 0 64px; text-align: right; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; }
.tg-vrow-seg { flex: 0 0 auto; display: inline-flex; border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-sm, 8px); overflow: hidden; }
.tg-seg-btn { border: none; background: transparent; color: var(--dsw-alias-label-secondary, GrayText); padding: 2px 8px; font-size: 12px; line-height: 18px; cursor: pointer; font-family: inherit; }
.tg-seg-btn + .tg-seg-btn { border-left: 0.5px solid var(--dsw-alias-border-l2, GrayText); }
.tg-seg-btn[aria-checked="true"] { background: var(--dsw-alias-interactive-bg-active); color: var(--dsw-alias-label-primary, CanvasText); font-weight: 600; }
.tg-seg-btn[aria-checked="true"][data-state="pinned"] { color: var(--dsw-alias-state-business-primary); }
.tg-seg-btn[aria-checked="true"][data-state="denied"] { color: var(--dsw-alias-state-error-primary); }
.tg-savebar { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; background: var(--dsw-alias-bg-layer-2, Canvas); border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); box-shadow: var(--dsw-elevation-soft, 0 -2px 12px rgba(0, 0, 0, 0.12)); margin-top: 8px; z-index: 5; }
.tg-savebar-hint { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); flex: 1 1 240px; }
.tg-muted { color: var(--dsw-alias-label-tertiary, GrayText); font-size: 12px; line-height: 18px; }
.tg-pre { white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; background: var(--dsw-alias-bg-layer-2, Canvas); border: 0.5px solid var(--dsw-alias-border-l2, GrayText); border-radius: var(--dsw-radius-sm, 8px); padding: 8px; margin: 4px 0; max-height: 260px; overflow: auto; }
.tg-list { margin: 4px 0; padding-left: 18px; font-size: 13px; line-height: 20px; }
.tg-section-title { font-size: 13px; line-height: 20px; font-weight: 600; margin: 10px 0 4px; }
.tg-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 8px 16px; }
.tg-field { display: flex; flex-direction: column; gap: 2px; font-size: 13px; line-height: 20px; }
.tg-field-label { color: var(--dsw-alias-label-secondary, GrayText); }
.tg-diff-add { color: var(--dsw-alias-state-success-primary); }
.tg-diff-del { color: var(--dsw-alias-state-error-primary); }
.tg-github-card { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 4px 8px; border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-md, 12px); color: var(--dsw-alias-label-primary, CanvasText); text-decoration: none; background: var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-1, Canvas)); box-shadow: var(--dsw-elevation-soft, 0 1px 2px rgba(0, 0, 0, 0.06)); max-width: 100%; flex: 0 1 auto; transition: background-color 0.15s ease, border-color 0.15s ease; }
.tg-github-card__icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex: 0 0 auto; border-radius: var(--dsw-radius-sm, 8px); background: var(--dsw-alias-bg-layer-2, Canvas); color: var(--dsw-alias-label-primary, CanvasText); }
.tg-github-card__text { display: flex; flex-direction: column; gap: 1px; min-width: 0; line-height: 16px; }
.tg-github-card__label { font-size: 12px; line-height: 16px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 190px; }
.tg-github-card__repo { font-size: 11px; line-height: 14px; color: var(--dsw-alias-label-tertiary, GrayText); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 190px; }
.tg-github-card__version { flex: 0 0 auto; padding: 1px 6px; border: 0.5px solid var(--dsw-alias-border-l4, GrayText); border-radius: 999px; corner-shape: round; background: var(--dsw-alias-bg-layer-2, Canvas); color: var(--dsw-alias-label-secondary, GrayText); font-size: 10px; line-height: 14px; font-weight: 600; font-variant-numeric: tabular-nums; }
.tg-github-card__arrow { display: inline-flex; flex: 0 0 auto; color: var(--dsw-alias-label-tertiary, GrayText); transition: transform 0.15s ease; }
.tg-pool-groups { display: flex; flex-direction: column; gap: 10px; }
.tg-pool-group { border: 0.5px solid var(--dsw-alias-border-l4, GrayText); border-radius: var(--dsw-radius-lg, 16px); background: var(--dsw-alias-card-fill, Canvas); overflow: hidden; }
.tg-pool-group-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; background: var(--dsw-alias-bg-layer-2, Canvas); border-bottom: 0.5px solid var(--dsw-alias-border-l4, GrayText); }
.tg-group-toggle { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; padding: 4px 6px; border: 0; border-radius: var(--dsw-radius-sm, 8px); background: transparent; color: inherit; font: inherit; cursor: pointer; text-align: left; max-width: 100%; }
.tg-pool-group-name { font-size: 14px; line-height: 20px; overflow-wrap: anywhere; }
.tg-caret { flex: 0 0 auto; transition: transform 0.15s ease; }
.tg-caret--open { transform: rotate(90deg); }
.tg-pool-group-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.tg-pool-group-badges:empty { display: none; }
.tg-pool-group-toggle > .tg-badge { flex: 0 0 auto; white-space: nowrap; overflow-wrap: normal; }
.tg-pool-group-table { max-height: 460px; overflow: auto; border: 0; border-radius: 0; margin: 0; }
.tg-pool-group-table thead th { position: sticky; top: 0; z-index: 1; background: var(--dsw-alias-card-fill, Canvas); }
.tg-pool-group-controls { gap: 4px; align-items: center; }
.tg-pool-catalog-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin: 4px 2px 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-pool-catalog-sources { opacity: 0.85; overflow-wrap: anywhere; }
.tg-pool-group-toggle { flex: 1 1 320px; min-width: 0; align-items: flex-start; }
.tg-pool-group-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.tg-pool-group-titleline { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.tg-plugin-mark { width: 24px; height: 24px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; overflow: hidden; background: var(--dsw-alias-bg-layer-3, Canvas); border: 0.5px solid var(--dsw-alias-border-l4, GrayText); }
.tg-plugin-icon { width: 20px; height: 20px; object-fit: contain; display: block; }
.tg-plugin-monogram { font-size: 12px; line-height: 1; font-weight: 600; color: var(--dsw-alias-label-secondary, GrayText); }
.tg-plugin-package { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary, GrayText); overflow-wrap: anywhere; }
.tg-plugin-version { font-size: 11px; line-height: 16px; padding: 0 5px; border-radius: 999px; corner-shape: round; border: 0.5px solid var(--dsw-alias-border-l4, GrayText); color: var(--dsw-alias-label-secondary, GrayText); font-variant-numeric: tabular-nums; }
.tg-plugin-desc { font-size: 12px; line-height: 17px; color: var(--dsw-alias-label-secondary, GrayText); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: min(100%, 760px); }
.tg-audit-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin-bottom: 10px; }
.tg-audit-stat { border: 0.5px solid var(--dsw-alias-border-l4, GrayText); border-radius: var(--dsw-radius-md, 12px); padding: 8px 10px; background: var(--dsw-alias-bg-layer-1, Canvas); min-width: 0; }
.tg-audit-stat-k { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-audit-stat-v { font-size: 16px; line-height: 22px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.tg-audit-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-bottom: 8px; }
.tg-audit-field { display: flex; flex-direction: column; gap: 2px; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-secondary, GrayText); min-width: 0; flex: 1 1 140px; }
.tg-audit-field .tg-input, .tg-audit-field .tg-select { width: 100%; }
.tg-audit-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-end; }
.tg-audit-detail { margin-top: 10px; border: 0.5px solid var(--dsw-alias-border-l3, GrayText); border-radius: var(--dsw-radius-lg, 16px); padding: 10px 12px; background: var(--dsw-alias-bg-layer-1, Canvas); }
.tg-audit-detail-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.tg-audit-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 6px 16px; font-size: 13px; line-height: 20px; }
.tg-audit-detail-k { font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-tertiary, GrayText); }
.tg-audit-detail-v { overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.tg-audit-detail-detail { margin-top: 8px; }
.tg-row--selected { outline: 1px solid var(--dsw-alias-state-business-primary); outline-offset: -1px; }
.tg-group-toggle:focus-visible, .tg-github-card:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
@media (hover: hover) {
  .tg-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-btn--primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-button-primary-fill)); }
  .tg-btn--danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger); }
  .tg-btn--ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-iconbtn:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-tab:hover { color: var(--dsw-alias-label-primary, CanvasText); }
  .tg-ws-pill:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-vrow:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-vrow--group:hover { background: var(--dsw-alias-card-fill-hover, var(--dsw-alias-card-fill)); }
  .tg-seg-btn:hover { color: var(--dsw-alias-label-primary, CanvasText); }
  .tg-group-toggle:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .tg-github-card:hover { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l2, GrayText); }
  .tg-github-card:hover .tg-github-card__arrow { transform: translate(1px, -1px); }
  .tg-audit-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
@media (prefers-reduced-motion: reduce) { .tg-progress-fill, .tg-skeleton, .tg-caret, .tg-github-card, .tg-github-card__arrow { transition: none; animation: none; } }
@media (max-width: 720px) {
  .tg-root { padding: 12px 12px 96px; }
  .tg-vrow-tags { display: none; }
  .tg-form-grid { grid-template-columns: 1fr; }
  .tg-card { padding: 12px; }
  .tg-title { font-size: 18px; line-height: 26px; }
  .tg-savebar { padding: 8px; }
  .tg-btn { min-height: 36px; }
  .tg-pager-btn { min-height: 36px; min-width: 36px; }
  .tg-pager-select { min-height: 36px; }
  .tg-iconbtn { min-height: 36px; min-width: 36px; }
  .tg-seg-btn { min-height: 32px; }
  .tg-group-toggle, .tg-github-card { min-height: 36px; }
  .tg-plugin-desc { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .tg-ws-pill { min-height: 36px; }
}
@media (max-width: 480px) {
  .tg-header { gap: 6px; }
  .tg-session-select, .tg-select { max-width: 100%; }
  .tg-vrow-tokens { display: none; }
  .tg-modal { width: 96vw; }
  .tg-drawer { width: 100vw; border-radius: 0; }
  .tg-pager { flex-direction: column; align-items: stretch; }
  .tg-pager-controls { justify-content: space-between; }
  .tg-pager-select { min-height: 36px; }
  .tg-toast-host { left: 8px; right: 8px; bottom: 8px; }
  .tg-toast { max-width: none; }
  .tg-github-card { padding: 4px 7px; gap: 6px; }
  .tg-github-card__icon { width: 24px; height: 24px; }
  .tg-github-card__label { max-width: 128px; }
  .tg-github-card__repo { display: none; }
  .tg-audit-field { flex: 1 1 100%; }
}
` /** 侧栏图标（内联 SVG，currentColor，≤2KB）。 */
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

/** v1.18：GitHub 信息卡片外链箭头（内联 SVG，currentColor）。 */
export function ExternalLinkIcon(props: { size?: number }): ReactElement {
  const size = props.size ?? 14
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
    h('path', { key: 'a1', d: 'M7 17 17 7' }),
    h('path', { key: 'a2', d: 'M8 7h9v9' }),
  )
}

/** v1.17：GitHub 链接卡片图标（内联 SVG，currentColor）。 */
export function GithubIcon(props: { size?: number }): ReactElement {
  const size = props.size ?? 18
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'currentColor',
      'aria-hidden': 'true',
    },
    h('path', {
      d: 'M12 2C6.48 2 2 6.58 2 12.26c0 4.54 2.87 8.39 6.84 9.75.5.09.68-.22.68-.49 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.49-1.11-1.49-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.38 9.38 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.26C22 6.58 17.52 2 12 2z',
    }),
  )
}
