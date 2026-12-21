/** 审计页（v1.17）：服务端过滤/分页/统计/分面、事件详情、CSV/JSON 导出（脱敏字段）。 */
import { h, memo, useE, useM, useR, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, errorText, isAborted } from '../api.js'
import { Button, Card, Empty, ErrorBox, Pagination, Skeleton, type ToastMessage } from '../ui.js'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from '../pagination.js'
import type { AuditEvent, AuditExportResult, AuditQueryResult } from '../types.js'

const TIME_RANGES = ['all', '15m', '1h', '24h', '7d', '30d'] as const
type TimeRange = (typeof TIME_RANGES)[number]
const RANGE_MS: Record<Exclude<TimeRange, 'all'>, number> = {
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '24h': 24 * 60 * 60_000,
  '7d': 7 * 24 * 60 * 60_000,
  '30d': 30 * 24 * 60 * 60_000,
}
const ACTORS = ['policy', 'user', 'guard', 'system'] as const

interface Filters {
  kind: string
  tool: string
  actor: string
  workspace: string
  reasonCode: string
  q: string
  timeRange: TimeRange
}

function filterParams(f: Filters): URLSearchParams {
  const params = new URLSearchParams()
  if (f.kind.trim() !== '') params.set('kind', f.kind.trim())
  if (f.tool.trim() !== '') params.set('tool', f.tool.trim())
  if (f.actor !== '') params.set('actor', f.actor)
  if (f.workspace !== '') params.set('workspace', f.workspace)
  if (f.reasonCode !== '') params.set('reasonCode', f.reasonCode)
  if (f.q.trim() !== '') params.set('q', f.q.trim())
  if (f.timeRange !== 'all') params.set('since', String(Date.now() - RANGE_MS[f.timeRange]))
  return params
}

function eventDetailText(ev: AuditEvent): string {
  if (!ev.detail) return '—'
  const entries = Object.entries(ev.detail)
  return entries.length > 0 ? entries.map(([k, v]) => `${k}=${String(v)}`).join(' ') : '—'
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString()
  } catch {
    return String(ts)
  }
}

function formatIso(ts: number): string {
  try {
    return new Date(ts).toISOString()
  } catch {
    return String(ts)
  }
}

function AuditPageImpl(props: {
  refreshKey: number
  initialTool?: string
  onOpenPool?: () => void
  notify?: (kind: ToastMessage['kind'], text: string) => void
}): ReactElement {
  const [kind, setKind] = useS('')
  const [tool, setTool] = useS(props.initialTool ?? '')
  const [actor, setActor] = useS('')
  const [workspace, setWorkspace] = useS('')
  const [reasonCode, setReasonCode] = useS('')
  const [q, setQ] = useS('')
  const [timeRange, setTimeRange] = useS<TimeRange>('all')
  const [result, setResult] = useS<AuditQueryResult | null>(null)
  const [error, setError] = useS<string | null>(null)
  const [localKey, setLocalKey] = useS(0)
  const [page, setPage] = useS(1)
  const [pageSize, setPageSize] = useS<number>(DEFAULT_PAGE_SIZE)
  const [selectedIdx, setSelectedIdx] = useS<number | null>(null)
  const [exporting, setExporting] = useS<'csv' | 'json' | null>(null)
  const resultSigRef = useR('')

  const filters: Filters = { kind, tool, actor, workspace, reasonCode, q, timeRange }
  const notify = props.notify ?? (() => undefined)

  useE(() => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      const params = filterParams({ kind, tool, actor, workspace, reasonCode, q, timeRange })
      params.set('limit', String(pageSize))
      params.set('offset', String((page - 1) * pageSize))
      params.set('order', 'desc')
      apiGet<AuditQueryResult>(`${API.audit}/query?${params.toString()}`, { signal: ctrl.signal })
        .then((res) => {
          const sig = JSON.stringify(res)
          if (sig !== resultSigRef.current) {
            resultSigRef.current = sig
            setResult(res)
          }
          setError(null)
        })
        .catch((err) => {
          if (!isAborted(err)) setError(errorText(err).code)
        })
    }, 200)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [
    props.refreshKey,
    kind,
    tool,
    actor,
    workspace,
    reasonCode,
    q,
    timeRange,
    page,
    pageSize,
    localKey,
  ])

  const pageCount = useM(
    () => Math.max(1, Math.ceil((result?.total ?? 0) / pageSize)),
    [result?.total, pageSize],
  )

  useE(() => {
    if (result && page > pageCount) setPage(pageCount)
  }, [result, page, pageCount])

  useE(() => {
    setSelectedIdx(null)
  }, [kind, tool, actor, workspace, reasonCode, q, timeRange, page, pageSize])

  const selected = useM(() => {
    if (!result || selectedIdx === null) return null
    return result.items[selectedIdx - result.offset] ?? null
  }, [result, selectedIdx])

  const hasFilters =
    kind.trim() !== '' ||
    tool.trim() !== '' ||
    actor !== '' ||
    workspace !== '' ||
    reasonCode !== '' ||
    q.trim() !== '' ||
    timeRange !== 'all'

  const clearFilters = (): void => {
    setKind('')
    setTool('')
    setActor('')
    setWorkspace('')
    setReasonCode('')
    setQ('')
    setTimeRange('all')
    setPage(1)
  }

  const runExport = (format: 'csv' | 'json'): void => {
    if (exporting !== null) return
    setExporting(format)
    const params = filterParams(filters)
    params.set('format', format)
    apiGet<AuditExportResult>(`${API.audit}/export?${params.toString()}`)
      .then((res) => {
        try {
          const blob = new Blob([res.content], { type: res.mime })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = res.filename
          document.body.appendChild(a)
          a.click()
          a.remove()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch {
          // 下载触发失败仍给出可感知提示
          notify('error', t('gateway.audit.export.failed'))
          return
        }
        notify(
          'success',
          res.truncated
            ? t('gateway.audit.export.doneTruncated', { count: res.exported, total: res.total })
            : t('gateway.audit.export.done', { count: res.exported }),
        )
      })
      .catch((err) => {
        notify('error', `${t('gateway.audit.export.failed')} (${errorText(err).code})`)
      })
      .finally(() => setExporting(null))
  }

  const facets = result?.facets
  const workspaceOptions = facets?.workspaces ?? []
  const reasonOptions = facets?.reasonCodes ?? []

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
      result
        ? h(
            'div',
            { className: 'tg-audit-stats' },
            h(
              'div',
              { className: 'tg-audit-stat' },
              h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.stored')),
              h(
                'div',
                { className: 'tg-audit-stat-v', 'data-audit-stat': 'stored' },
                String(result.stats.stored),
              ),
            ),
            h(
              'div',
              { className: 'tg-audit-stat' },
              h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.matched')),
              h(
                'div',
                { className: 'tg-audit-stat-v', 'data-audit-stat': 'matched' },
                String(result.total),
              ),
            ),
            h(
              'div',
              { className: 'tg-audit-stat' },
              h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.dropped')),
              h(
                'div',
                { className: 'tg-audit-stat-v', 'data-audit-stat': 'dropped' },
                String(result.stats.dropped),
              ),
            ),
            h(
              'div',
              { className: 'tg-audit-stat' },
              h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.retention')),
              h(
                'div',
                { className: 'tg-audit-stat-v', 'data-audit-stat': 'retention' },
                t('gateway.audit.summary.days', { days: result.stats.retentionDays }),
              ),
            ),
            h(
              'div',
              { className: 'tg-audit-stat' },
              h('div', { className: 'tg-audit-stat-k' }, t('gateway.audit.summary.maxEntries')),
              h('div', { className: 'tg-audit-stat-v' }, String(result.stats.maxEntries)),
            ),
          )
        : null,
      h(
        'div',
        { className: 'tg-audit-filters' },
        h(
          'label',
          { className: 'tg-audit-field', style: { flex: '2 1 220px' } },
          h('span', null, t('gateway.audit.filterQ')),
          h('input', {
            className: 'tg-input',
            placeholder: t('gateway.audit.filterQPlaceholder'),
            value: q,
            onChange: (ev: { target: { value: string } }) => {
              setQ(ev.target.value)
              setPage(1)
            },
          }),
        ),
        h(
          'label',
          { className: 'tg-audit-field' },
          h('span', null, t('gateway.audit.filterKind')),
          h('input', {
            className: 'tg-input',
            list: 'tg-audit-kinds',
            placeholder: t('gateway.audit.filterKindPlaceholder'),
            value: kind,
            onChange: (ev: { target: { value: string } }) => {
              setKind(ev.target.value)
              setPage(1)
            },
          }),
          h(
            'datalist',
            { id: 'tg-audit-kinds' },
            (facets?.kinds ?? []).map((f) =>
              h('option', { key: f.value, value: f.value }, String(f.count)),
            ),
          ),
        ),
        h(
          'label',
          { className: 'tg-audit-field' },
          h('span', null, t('gateway.audit.filterTool')),
          h('input', {
            className: 'tg-input',
            list: 'tg-audit-tools',
            placeholder: t('gateway.audit.filterToolPlaceholder'),
            value: tool,
            onChange: (ev: { target: { value: string } }) => {
              setTool(ev.target.value)
              setPage(1)
            },
          }),
          h(
            'datalist',
            { id: 'tg-audit-tools' },
            (facets?.tools ?? []).map((f) =>
              h('option', { key: f.value, value: f.value }, String(f.count)),
            ),
          ),
        ),
        h(
          'label',
          { className: 'tg-audit-field' },
          h('span', null, t('gateway.audit.filterActor')),
          h(
            'select',
            {
              className: 'tg-select',
              value: actor,
              onChange: (ev: { target: { value: string } }) => {
                setActor(ev.target.value)
                setPage(1)
              },
            },
            h('option', { key: 'all', value: '' }, t('gateway.audit.allActors')),
            ACTORS.map((a) => h('option', { key: a, value: a }, t(`gateway.audit.actor.${a}`))),
          ),
        ),
        h(
          'label',
          { className: 'tg-audit-field' },
          h('span', null, t('gateway.audit.filterWorkspace')),
          h(
            'select',
            {
              className: 'tg-select',
              value: workspace,
              onChange: (ev: { target: { value: string } }) => {
                setWorkspace(ev.target.value)
                setPage(1)
              },
            },
            h('option', { key: 'all', value: '' }, t('gateway.audit.allWorkspaces')),
            workspace !== '' && !workspaceOptions.some((w) => w.value === workspace)
              ? h('option', { key: 'current', value: workspace }, workspace)
              : null,
            workspaceOptions.map((w) =>
              h(
                'option',
                { key: w.value, value: w.value },
                t('gateway.audit.optionWithCount', { value: w.value, count: w.count }),
              ),
            ),
          ),
        ),
        h(
          'label',
          { className: 'tg-audit-field' },
          h('span', null, t('gateway.audit.filterReasonCode')),
          h(
            'select',
            {
              className: 'tg-select',
              value: reasonCode,
              onChange: (ev: { target: { value: string } }) => {
                setReasonCode(ev.target.value)
                setPage(1)
              },
            },
            h('option', { key: 'all', value: '' }, t('gateway.audit.allReasonCodes')),
            reasonCode !== '' && !reasonOptions.some((r) => r.value === reasonCode)
              ? h('option', { key: 'current', value: reasonCode }, reasonCode)
              : null,
            reasonOptions.map((r) =>
              h(
                'option',
                { key: r.value, value: r.value },
                t('gateway.audit.optionWithCount', { value: r.value, count: r.count }),
              ),
            ),
          ),
        ),
        h(
          'label',
          { className: 'tg-audit-field', style: { flex: '0 1 140px' } },
          h('span', null, t('gateway.audit.filterTime')),
          h(
            'select',
            {
              className: 'tg-select',
              value: timeRange,
              onChange: (ev: { target: { value: string } }) => {
                setTimeRange(ev.target.value as TimeRange)
                setPage(1)
              },
            },
            TIME_RANGES.map((r) => h('option', { key: r, value: r }, t(`gateway.audit.time.${r}`))),
          ),
        ),
        h(
          'div',
          { className: 'tg-audit-actions' },
          h(
            Button,
            { variant: 'default', onClick: () => setLocalKey((k) => k + 1) },
            t('gateway.nav.refresh'),
          ),
          hasFilters
            ? h(
                Button,
                { variant: 'ghost', onClick: clearFilters },
                t('gateway.audit.clearFilters'),
              )
            : null,
          h(
            Button,
            {
              variant: 'default',
              disabled: exporting !== null,
              onClick: () => runExport('csv'),
            },
            exporting === 'csv' ? t('gateway.audit.exporting') : t('gateway.audit.exportCsv'),
          ),
          h(
            Button,
            {
              variant: 'default',
              disabled: exporting !== null,
              onClick: () => runExport('json'),
            },
            exporting === 'json' ? t('gateway.audit.exporting') : t('gateway.audit.exportJson'),
          ),
        ),
      ),
      h('p', { className: 'tg-inline-note' }, t('gateway.audit.note')),
      error ? h(ErrorBox, { code: error, onRetry: () => setLocalKey((k) => k + 1) }) : null,
      result === null && !error
        ? h(Skeleton, { cards: 2 })
        : result === null || result.items.length === 0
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
                    h('th', null, t('gateway.audit.col.actions')),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  result.items.map((ev, i) => {
                    const absIdx = result.offset + i
                    const detail = eventDetailText(ev)
                    const rowKey = `${ev.ts}-${absIdx}`
                    const isSelected = selectedIdx === absIdx
                    return h(
                      'tr',
                      {
                        key: rowKey,
                        className: `tg-audit-row${isSelected ? ' tg-row--selected' : ''}`,
                        'aria-selected': isSelected ? 'true' : undefined,
                      },
                      h('td', null, formatTime(ev.ts)),
                      h('td', null, ev.kind),
                      h('td', null, t(`gateway.audit.actor.${ev.actor}`)),
                      h('td', { title: ev.tool }, ev.tool ?? '—'),
                      h('td', null, ev.reasonCode ?? '—'),
                      h('td', { title: ev.workspace }, ev.workspace ?? '—'),
                      h('td', { className: 'tg-cell-wrap', title: detail }, detail),
                      h(
                        'td',
                        null,
                        h(
                          Button,
                          {
                            variant: 'ghost',
                            'aria-expanded': isSelected ? 'true' : 'false',
                            onClick: () => setSelectedIdx(isSelected ? null : absIdx),
                          },
                          isSelected
                            ? t('gateway.audit.detail.close')
                            : t('gateway.audit.action.detail'),
                        ),
                      ),
                    )
                  }),
                ),
              ),
            ),
      selected
        ? h(
            'section',
            {
              className: 'tg-audit-detail',
              'aria-label': t('gateway.audit.detail.title'),
              'data-audit-detail': 'true',
            },
            h(
              'div',
              { className: 'tg-audit-detail-head' },
              h('strong', null, t('gateway.audit.detail.title')),
              h(
                Button,
                { variant: 'ghost', onClick: () => setSelectedIdx(null) },
                t('gateway.audit.detail.close'),
              ),
            ),
            h(
              'div',
              { className: 'tg-audit-detail-grid' },
              h(
                'div',
                null,
                h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.time')),
                h(
                  'div',
                  { className: 'tg-audit-detail-v' },
                  `${formatTime(selected.ts)} · ${formatIso(selected.ts)}`,
                ),
              ),
              h(
                'div',
                null,
                h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.kind')),
                h('div', { className: 'tg-audit-detail-v' }, selected.kind),
              ),
              h(
                'div',
                null,
                h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.actor')),
                h(
                  'div',
                  { className: 'tg-audit-detail-v' },
                  t(`gateway.audit.actor.${selected.actor}`),
                ),
              ),
              h(
                'div',
                null,
                h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.tool')),
                h('div', { className: 'tg-audit-detail-v' }, selected.tool ?? '—'),
              ),
              h(
                'div',
                null,
                h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.code')),
                h('div', { className: 'tg-audit-detail-v' }, selected.reasonCode ?? '—'),
              ),
              h(
                'div',
                null,
                h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.col.workspace')),
                h('div', { className: 'tg-audit-detail-v' }, selected.workspace ?? '—'),
              ),
            ),
            selected.detail
              ? h(
                  'div',
                  { className: 'tg-audit-detail-detail' },
                  h('div', { className: 'tg-audit-detail-k' }, t('gateway.audit.detail.raw')),
                  h('pre', { className: 'tg-pre' }, JSON.stringify(selected.detail, null, 2)),
                )
              : null,
          )
        : null,
      h(Pagination, {
        page,
        pageCount,
        total: result?.total ?? 0,
        pageSize,
        pageSizes: PAGE_SIZES,
        onPageChange: (next: number) => {
          setSelectedIdx(null)
          setPage(next)
        },
        onPageSizeChange: (next: number) => {
          setSelectedIdx(null)
          setPageSize(next)
          setPage(1)
        },
      }),
    ),
  )
}

export const AuditPage = memo(AuditPageImpl)
