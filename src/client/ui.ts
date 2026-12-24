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

export { PANEL_CSS } from './panel-css.js'
export { ExternalLinkIcon, GatewayIcon, GithubIcon } from './icons.js'
