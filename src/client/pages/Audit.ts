/** 审计页：最近事件表（类型前缀 / 工具过滤 / 分页），仅展示脱敏字段。 */
import { h, useE, useM, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, errorText, isAborted } from '../api.js'
import { Button, Card, Empty, ErrorBox, Pagination, Skeleton } from '../ui.js'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, paginate } from '../pagination.js'
import type { AuditEvent } from '../types.js'

const AUDIT_FETCH_LIMIT = 500

export function AuditPage(props: {
  refreshKey: number
  initialTool?: string
  onOpenPool?: () => void
}): ReactElement {
  const [kind, setKind] = useS('')
  const [tool, setTool] = useS(props.initialTool ?? '')
  const [events, setEvents] = useS<AuditEvent[] | null>(null)
  const [error, setError] = useS<string | null>(null)
  const [localKey, setLocalKey] = useS(0)
  const [page, setPage] = useS(1)
  const [pageSize, setPageSize] = useS<number>(DEFAULT_PAGE_SIZE)

  useE(() => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: String(AUDIT_FETCH_LIMIT) })
      if (kind.trim() !== '') params.set('kind', kind.trim())
      apiGet<AuditEvent[]>(`${API.audit}?${params.toString()}`, { signal: ctrl.signal })
        .then((list) => {
          setEvents(list)
          setError(null)
        })
        .catch((err) => {
          if (!isAborted(err)) setError(errorText(err).code)
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [props.refreshKey, kind, localKey])

  const filtered = useM(
    () =>
      (events ?? []).filter((ev) =>
        tool.trim() === ''
          ? true
          : (ev.tool ?? '').toLowerCase().includes(tool.trim().toLowerCase()),
      ),
    [events, tool],
  )
  const slice = useM(() => paginate(filtered, page, pageSize), [filtered, page, pageSize])

  useE(() => {
    if (page !== slice.page) setPage(slice.page)
  }, [page, slice.page])

  const hasFilters = kind.trim() !== '' || tool.trim() !== ''
  const clearFilters = (): void => {
    setKind('')
    setTool('')
    setPage(1)
  }

  return h(
    'div',
    null,
    h(
      Card,
      {
        title: t('gateway.audit.title'),
        actions: props.onOpenPool
          ? h(Button, { variant: 'ghost', onClick: props.onOpenPool }, t('gateway.audit.openPool'))
          : undefined,
      },
      h(
        'div',
        { className: 'tg-toolbar' },
        h('input', {
          className: 'tg-input',
          placeholder: t('gateway.audit.filterKind'),
          'aria-label': t('gateway.audit.filterKind'),
          value: kind,
          onChange: (ev: { target: { value: string } }) => {
            setKind(ev.target.value)
            setPage(1)
          },
        }),
        h('input', {
          className: 'tg-input',
          placeholder: t('gateway.audit.filterTool'),
          'aria-label': t('gateway.audit.filterTool'),
          value: tool,
          onChange: (ev: { target: { value: string } }) => {
            setTool(ev.target.value)
            setPage(1)
          },
        }),
        h(
          Button,
          {
            variant: 'default',
            onClick: () => setLocalKey((k) => k + 1),
          },
          t('gateway.nav.refresh'),
        ),
        hasFilters
          ? h(Button, { variant: 'ghost', onClick: clearFilters }, t('gateway.audit.clearFilters'))
          : null,
        h(
          'span',
          { className: 'tg-muted' },
          t('gateway.pagination.totalOnly', { total: filtered.length }),
        ),
      ),
      h('p', { className: 'tg-inline-note' }, t('gateway.audit.note')),
      error ? h(ErrorBox, { code: error, onRetry: () => setLocalKey((k) => k + 1) }) : null,
      events === null && !error
        ? h(Skeleton, { cards: 2 })
        : filtered.length === 0
          ? h(Empty, { text: t('gateway.audit.empty') })
          : h(
              'div',
              {
                className: 'tg-table-wrap',
                tabIndex: 0,
                role: 'region',
                'aria-label': t('gateway.audit.title'),
              },
              h(
                'table',
                { className: 'tg-table' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, t('gateway.audit.col.time')),
                    h('th', null, t('gateway.audit.col.kind')),
                    h('th', null, t('gateway.audit.col.actor')),
                    h('th', null, t('gateway.audit.col.tool')),
                    h('th', null, t('gateway.audit.col.code')),
                    h('th', null, t('gateway.audit.col.workspace')),
                    h('th', null, t('gateway.audit.col.detail')),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  slice.items.map((ev, i) => {
                    const detail = ev.detail
                      ? Object.entries(ev.detail)
                          .map(([k, v]) => `${k}=${String(v)}`)
                          .join(' ')
                      : '—'
                    return h(
                      'tr',
                      { key: `${ev.ts}-${(slice.start + i).toString()}` },
                      h('td', null, new Date(ev.ts).toLocaleString()),
                      h('td', null, ev.kind),
                      h('td', null, ev.actor),
                      h('td', { title: ev.tool }, ev.tool ?? '—'),
                      h('td', null, ev.reasonCode ?? '—'),
                      h('td', { title: ev.workspace }, ev.workspace ?? '—'),
                      h('td', { className: 'tg-cell-wrap', title: detail }, detail),
                    )
                  }),
                ),
              ),
            ),
      h(Pagination, {
        page: slice.page,
        pageCount: slice.pageCount,
        total: filtered.length,
        pageSize,
        pageSizes: PAGE_SIZES,
        onPageChange: setPage,
        onPageSizeChange: (next: number) => {
          setPageSize(next)
          setPage(1)
        },
      }),
    ),
  )
}
