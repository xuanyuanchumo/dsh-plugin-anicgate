/** v1.34：审计页统计与过滤条展示域（从 pages/Audit.ts 拆分）：无状态展示，数据与动作由页面注入。 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Button } from '../../ui.js'
import type { AuditQueryResult } from '../../types.js'
import { ACTORS, TIME_RANGES, type FilterKey, type Filters, type TimeRange } from './model.js'

export function AuditStats(props: { result: AuditQueryResult }): ReactElement {
  const { result } = props
  return h(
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
}

export interface AuditFilterBarProps {
  value: Filters
  facets: AuditQueryResult['facets'] | undefined
  hasFilters: boolean
  exporting: 'csv' | 'json' | null
  onField: (key: FilterKey, value: string) => void
  onClear: () => void
  onRefresh: () => void
  onExport: (format: 'csv' | 'json') => void
}

export function AuditFilterBar(props: AuditFilterBarProps): ReactElement {
  const { value, facets, hasFilters, exporting, onField, onClear, onRefresh, onExport } = props
  const { q, kind, tool, actor, workspace, reasonCode, timeRange } = value
  const workspaceOptions = facets?.workspaces ?? []
  const reasonOptions = facets?.reasonCodes ?? []
  return h(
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
        onChange: (ev: { target: { value: string } }) => onField('q', ev.target.value),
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
        onChange: (ev: { target: { value: string } }) => onField('kind', ev.target.value),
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
        onChange: (ev: { target: { value: string } }) => onField('tool', ev.target.value),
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
          onChange: (ev: { target: { value: string } }) => onField('actor', ev.target.value),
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
          onChange: (ev: { target: { value: string } }) => onField('workspace', ev.target.value),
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
          onChange: (ev: { target: { value: string } }) => onField('reasonCode', ev.target.value),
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
          onChange: (ev: { target: { value: string } }) =>
            onField('timeRange', ev.target.value as TimeRange),
        },
        TIME_RANGES.map((r) => h('option', { key: r, value: r }, t(`gateway.audit.time.${r}`))),
      ),
    ),
    h(
      'div',
      { className: 'tg-audit-actions' },
      h(Button, { variant: 'default', onClick: onRefresh }, t('gateway.nav.refresh')),
      hasFilters
        ? h(Button, { variant: 'ghost', onClick: onClear }, t('gateway.audit.clearFilters'))
        : null,
      h(
        Button,
        {
          variant: 'default',
          disabled: exporting !== null,
          onClick: () => onExport('csv'),
        },
        exporting === 'csv' ? t('gateway.audit.exporting') : t('gateway.audit.exportCsv'),
      ),
      h(
        Button,
        {
          variant: 'default',
          disabled: exporting !== null,
          onClick: () => onExport('json'),
        },
        exporting === 'json' ? t('gateway.audit.exporting') : t('gateway.audit.exportJson'),
      ),
    ),
  )
}
