/** 审计页：最近事件表（类型前缀 / 工具过滤），仅展示脱敏字段。 */
import { h, useE, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, errorText, isAborted } from '../api.js'
import { Card, Empty, ErrorBox, Skeleton } from '../ui.js'
import type { AuditEvent } from '../types.js'

export function AuditPage(props: { refreshKey: number }): ReactElement {
  const [kind, setKind] = useS('')
  const [tool, setTool] = useS('')
  const [events, setEvents] = useS<AuditEvent[] | null>(null)
  const [error, setError] = useS<string | null>(null)
  const [localKey, setLocalKey] = useS(0)

  useE(() => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: '200' })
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

  const filtered = (events ?? []).filter((ev) =>
    tool.trim() === '' ? true : (ev.tool ?? '').toLowerCase().includes(tool.trim().toLowerCase()),
  )

  return h(
    'div',
    null,
    h(
      Card,
      { title: t('gateway.audit.title') },
      h(
        'div',
        { className: 'tg-toolbar' },
        h('input', {
          className: 'tg-input',
          placeholder: t('gateway.audit.filterKind'),
          'aria-label': t('gateway.audit.filterKind'),
          value: kind,
          onChange: (ev: { target: { value: string } }) => setKind(ev.target.value),
        }),
        h('input', {
          className: 'tg-input',
          placeholder: t('gateway.audit.filterTool'),
          'aria-label': t('gateway.audit.filterTool'),
          value: tool,
          onChange: (ev: { target: { value: string } }) => setTool(ev.target.value),
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'tg-btn tg-btn--default',
            onClick: () => setLocalKey((k) => k + 1),
          },
          t('gateway.nav.refresh'),
        ),
        h('span', { className: 'tg-muted' }, t('gateway.audit.note')),
      ),
      error ? h(ErrorBox, { code: error, onRetry: () => setLocalKey((k) => k + 1) }) : null,
      events === null && !error
        ? h(Skeleton, { cards: 2 })
        : filtered.length === 0
          ? h(Empty, { text: t('gateway.audit.empty') })
          : h(
              'div',
              { className: 'tg-table-wrap' },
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
                  filtered.map((ev, i) =>
                    h(
                      'tr',
                      { key: `${ev.ts}-${i}` },
                      h('td', null, new Date(ev.ts).toLocaleTimeString()),
                      h('td', null, ev.kind),
                      h('td', null, ev.actor),
                      h('td', null, ev.tool ?? '—'),
                      h('td', null, ev.reasonCode ?? '—'),
                      h('td', null, ev.workspace ?? '—'),
                      h(
                        'td',
                        null,
                        ev.detail
                          ? Object.entries(ev.detail)
                              .map(([k, v]) => `${k}=${String(v)}`)
                              .join(' ')
                          : '—',
                      ),
                    ),
                  ),
                ),
              ),
            ),
    ),
  )
}
