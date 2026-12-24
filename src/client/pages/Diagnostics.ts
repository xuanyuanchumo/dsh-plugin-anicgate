/**
 * v1.28：诊断与观测页（消费 GET /api/tool-gateway/diagnostics）。
 * 展示统一日志统计与最近日志、错误聚合、步骤摘要（churn 观测）、持久化写盘统计与指标计数器；
 * 仅在标签激活/手动刷新/页面静默同步时拉取，按内容签名去重避免轮询抖动；长日志表走共享分页。
 */
import { h, memo, useE, useM, useR, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, errorText, isAborted } from '../api.js'
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Pagination,
  Skeleton,
  type BadgeKind,
} from '../ui.js'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, paginate } from '../pagination.js'
import type {
  DiagnosticsLogEntry,
  DiagnosticsLogLevel,
  DiagnosticsSnapshot,
  StepSummary,
} from '../types.js'

const LEVELS: readonly DiagnosticsLogLevel[] = ['debug', 'info', 'warn', 'error']
type LevelFilter = 'all' | DiagnosticsLogLevel
const STEP_ROWS = 20
const METRIC_ROWS = 24

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString()
  } catch {
    return String(ts)
  }
}

function formatFull(ts: number): string {
  try {
    return new Date(ts).toLocaleString()
  } catch {
    return String(ts)
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

function levelKind(level: DiagnosticsLogLevel): BadgeKind {
  if (level === 'error') return 'danger'
  if (level === 'warn') return 'warning'
  if (level === 'info') return 'info'
  return 'muted'
}

function fieldsText(entry: DiagnosticsLogEntry): string {
  if (!entry.fields) return '—'
  const entries = Object.entries(entry.fields)
  if (entries.length === 0) return '—'
  return entries.map(([k, v]) => `${k}=${String(v)}`).join(' ')
}

function kvRow(key: string, value: string | number): ReactElement {
  return h(
    'div',
    { key, className: 'tg-kv' },
    h('span', { className: 'tg-kv-k' }, key),
    h('span', { className: 'tg-kv-v' }, String(value)),
  )
}

function stepRow(s: StepSummary): ReactElement {
  return h(
    'tr',
    { key: `step-${s.step}` },
    h('td', null, `#${s.step}`),
    h('td', null, formatTime(s.at)),
    h('td', null, h(Badge, { kind: s.changed ? 'warning' : 'muted' }, s.changed ? '✓' : '—')),
    h('td', null, s.visible),
    h('td', null, s.tokens),
    h('td', null, `+${s.added} / −${s.removed}`),
    h('td', null, s.blocked),
    h('td', null, s.candidates),
    h('td', { className: 'tg-cell-wrap', title: s.fingerprint }, s.fingerprint.slice(0, 8) || '—'),
    h('td', null, s.workspace ?? '—'),
  )
}

function DiagnosticsPageImpl(props: { refreshKey: number }): ReactElement {
  const [data, setData] = useS<DiagnosticsSnapshot | null>(null)
  const [error, setError] = useS<string | null>(null)
  const [localKey, setLocalKey] = useS(0)
  const [level, setLevel] = useS<LevelFilter>('all')
  const [page, setPage] = useS(1)
  const [pageSize, setPageSize] = useS<number>(DEFAULT_PAGE_SIZE)
  const sigRef = useR('')

  useE(() => {
    const ctrl = new AbortController()
    apiGet<DiagnosticsSnapshot>(API.diagnostics, { signal: ctrl.signal })
      .then((res) => {
        let sig = ''
        try {
          sig = JSON.stringify(res)
        } catch {
          sig = ''
        }
        if (sig === '' || sig !== sigRef.current) {
          sigRef.current = sig
          setData(res)
        }
        setError(null)
      })
      .catch((err) => {
        if (!isAborted(err)) setError(errorText(err).code)
      })
    return () => ctrl.abort()
  }, [props.refreshKey, localKey])

  // 过滤/分页结果缓存（memo 依赖明确，避免 2s 状态轮询引发整表重算）。
  const logs = useM<DiagnosticsLogEntry[]>(() => {
    const all = data ? [...data.logs].reverse() : []
    return level === 'all' ? all : all.filter((e) => e.level === level)
  }, [data, level])
  const slice = useM(() => paginate(logs, page, pageSize), [logs, page, pageSize])

  useE(() => {
    if (page !== slice.page) setPage(slice.page)
  }, [page, slice.page])

  const onLevel = (next: LevelFilter): void => {
    setLevel(next)
    setPage(1)
  }

  const actions = h(
    Button,
    {
      variant: 'default',
      onClick: () => {
        setLocalKey((k) => k + 1)
      },
    },
    t('gateway.nav.refresh'),
  )

  if (error && !data) {
    return h(
      Card,
      { title: t('gateway.diag.title') },
      h(ErrorBox, { code: error, onRetry: () => setLocalKey((k) => k + 1) }),
    )
  }
  if (!data) {
    return h(
      'div',
      null,
      h('p', { className: 'tg-muted' }, t('gateway.diag.loading')),
      h(Skeleton, { cards: 4 }),
    )
  }

  const ls = data.logStats
  const ss = data.steps.stats
  const persistence = data.persistence
  // AL-03：成员访问用 UTF-16 码元比较，保证跨 locale 顺序确定。
  const metrics = Object.entries(data.metrics).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const stepRows = [...data.steps.recent].slice(-STEP_ROWS).reverse()
  const errors = data.errors

  return h(
    'div',
    null,
    h(
      Card,
      {
        title: t('gateway.diag.title'),
        actions: [
          h(
            Badge,
            { key: 'ver', kind: 'muted', title: `${data.version} / API ${data.apiVersion}` },
            `v${data.version}`,
          ),
          actions,
        ],
      },
      h('p', { className: 'tg-muted' }, t('gateway.diag.subtitle', { time: formatFull(data.now) })),
      error
        ? h(
            'p',
            { className: 'tg-inline-note', role: 'status' },
            t('gateway.diag.stale', { code: error }),
          )
        : null,
    ),
    h(
      'div',
      { className: 'tg-grid' },
      h(
        Card,
        { title: t('gateway.diag.logStats') },
        kvRow(t('gateway.diag.log.emitted'), num(ls.emitted)),
        kvRow(t('gateway.diag.log.suppressed'), num(ls.suppressed)),
        kvRow(t('gateway.diag.log.dropped'), num(ls.dropped)),
        ...LEVELS.map((lv) => kvRow(lv, num(ls.byLevel?.[lv]))),
      ),
      h(
        Card,
        { title: t('gateway.diag.stepStats') },
        kvRow(t('gateway.diag.step.recorded'), num(ss.recorded)),
        kvRow(t('gateway.diag.step.changes'), num(ss.changes)),
        kvRow(t('gateway.diag.step.churnWarnings'), num(ss.churnWarnings)),
        kvRow(
          t('gateway.diag.step.windowChanges'),
          `${num(ss.windowChanges)} / ${num(ss.threshold)}`,
        ),
        kvRow(t('gateway.diag.step.buffered'), `${num(ss.buffered)} / ${num(ss.max)}`),
      ),
      h(
        Card,
        { title: t('gateway.diag.persistence') },
        persistence
          ? [
              kvRow(t('gateway.diag.persist.writes'), num(persistence.writes)),
              kvRow(t('gateway.diag.persist.writeFailures'), num(persistence.writeFailures)),
              kvRow(t('gateway.diag.persist.coalesced'), num(persistence.coalesced)),
              kvRow(t('gateway.diag.persist.lastWriteMs'), `${num(persistence.lastWriteMs)} ms`),
              kvRow(t('gateway.diag.persist.bytes'), formatBytes(num(persistence.bytes))),
            ]
          : h('p', { className: 'tg-muted' }, t('gateway.diag.persistence.none')),
      ),
      h(
        Card,
        { title: t('gateway.diag.metrics') },
        metrics.length === 0
          ? h('p', { className: 'tg-muted' }, t('gateway.common.none'))
          : h(
              'div',
              { className: 'tg-diag-metrics' },
              metrics
                .slice(0, METRIC_ROWS)
                .map(([k, v]) =>
                  h(
                    'span',
                    { key: k, className: 'tg-diag-metric', title: k },
                    `${k}: ${typeof v === 'number' ? Math.round(v * 100) / 100 : String(v)}`,
                  ),
                ),
              metrics.length > METRIC_ROWS
                ? h(
                    'span',
                    { className: 'tg-muted' },
                    t('gateway.diag.metrics.more', { count: metrics.length - METRIC_ROWS }),
                  )
                : null,
            ),
      ),
    ),
    h(
      Card,
      {
        title: t('gateway.diag.errors'),
        actions: h(Badge, { kind: errors.length > 0 ? 'danger' : 'muted' }, String(errors.length)),
      },
      errors.length === 0
        ? h(Empty, { text: t('gateway.diag.errors.none') })
        : h(
            'div',
            {
              className: 'tg-table-wrap',
              tabIndex: 0,
              role: 'region',
              'aria-label': t('gateway.diag.errors'),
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
                  h('th', null, t('gateway.diag.col.scope')),
                  h('th', null, t('gateway.diag.col.code')),
                  h('th', null, t('gateway.diag.col.count')),
                  h('th', null, t('gateway.diag.col.lastAt')),
                  h('th', null, t('gateway.diag.col.summary')),
                ),
              ),
              h(
                'tbody',
                null,
                errors.map((e, i) =>
                  h(
                    'tr',
                    { key: `${e.scope}-${e.code ?? ''}-${i}` },
                    h('td', null, e.scope),
                    h('td', null, e.code ? h(Badge, { kind: 'danger' }, e.code) : '—'),
                    h('td', null, e.count),
                    h('td', null, formatFull(e.lastAt)),
                    h('td', { className: 'tg-cell-wrap' }, e.summary || '—'),
                  ),
                ),
              ),
            ),
          ),
    ),
    h(
      Card,
      {
        title: t('gateway.diag.logs'),
        actions: h(
          'label',
          { className: 'tg-pager-size' },
          t('gateway.diag.logs.level'),
          h(
            'select',
            {
              className: 'tg-select tg-pager-select',
              value: level,
              'aria-label': t('gateway.diag.logs.level'),
              onChange: (ev: { target: { value: string } }) =>
                onLevel(ev.target.value as LevelFilter),
            },
            h('option', { value: 'all' }, t('gateway.diag.logs.level.all')),
            LEVELS.map((lv) => h('option', { key: lv, value: lv }, lv)),
          ),
        ),
      },
      slice.total === 0
        ? h(Empty, { text: t('gateway.diag.logs.none') })
        : [
            h(
              'div',
              {
                key: 'table',
                className: 'tg-table-wrap',
                tabIndex: 0,
                role: 'region',
                'aria-label': t('gateway.diag.logs'),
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
                    h('th', null, t('gateway.diag.col.time')),
                    h('th', null, t('gateway.diag.col.level')),
                    h('th', null, t('gateway.diag.col.event')),
                    h('th', null, t('gateway.diag.col.fields')),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  slice.items.map((e, i) =>
                    h(
                      'tr',
                      { key: `${e.at}-${e.event}-${i}` },
                      h('td', { title: formatFull(e.at) }, formatTime(e.at)),
                      h(
                        'td',
                        null,
                        h(Badge, { kind: levelKind(e.level) }, e.level),
                        e.suppressed
                          ? h(
                              'span',
                              { className: 'tg-muted' },
                              ` ${t('gateway.diag.logs.suppressedShort', { count: e.suppressed })}`,
                            )
                          : null,
                      ),
                      h('td', { className: 'tg-cell-wrap' }, e.event),
                      h('td', { className: 'tg-cell-wrap' }, fieldsText(e)),
                    ),
                  ),
                ),
              ),
            ),
            h(Pagination, {
              key: 'pager',
              page: slice.page,
              pageCount: slice.pageCount,
              total: slice.total,
              pageSize,
              pageSizes: PAGE_SIZES,
              summary: t('gateway.diag.logs.pager', {
                start: slice.start + 1,
                end: slice.end,
                total: slice.total,
              }),
              onPageChange: setPage,
              onPageSizeChange: (n: number) => {
                setPageSize(n)
                setPage(1)
              },
            }),
          ],
    ),
    h(
      Card,
      {
        title: t('gateway.diag.steps'),
        actions: h(
          Badge,
          { kind: 'muted' },
          t('gateway.diag.steps.recentNote', { count: stepRows.length }),
        ),
      },
      stepRows.length === 0
        ? h(Empty, { text: t('gateway.diag.steps.none') })
        : h(
            'div',
            {
              className: 'tg-table-wrap',
              tabIndex: 0,
              role: 'region',
              'aria-label': t('gateway.diag.steps'),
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
                  h('th', null, t('gateway.diag.col.step')),
                  h('th', null, t('gateway.diag.col.time')),
                  h('th', null, t('gateway.diag.col.changed')),
                  h('th', null, t('gateway.diag.col.visible')),
                  h('th', null, t('gateway.diag.col.tokens')),
                  h('th', null, t('gateway.diag.col.delta')),
                  h('th', null, t('gateway.diag.col.blocked')),
                  h('th', null, t('gateway.diag.col.candidates')),
                  h('th', null, t('gateway.diag.col.fingerprint')),
                  h('th', null, t('gateway.diag.col.workspace')),
                ),
              ),
              h('tbody', null, stepRows.map(stepRow)),
            ),
          ),
    ),
  )
}

export const DiagnosticsPage = memo(DiagnosticsPageImpl)
