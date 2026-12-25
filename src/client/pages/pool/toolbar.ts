/** v1.35：工具池页筛选工具条（从 pages/Pool.ts 拆分）：搜索/插件筛选/状态筛选/清空与计数，值由页面注入。 */
import { h, type ReactElement } from '../../react.js'
import { t, type Locale } from '../../i18n/dict.js'
import { Button } from '../../ui.js'
import { UNOWNED_GROUP_KEY } from '../../pool-groups.js'
import type { PoolPluginInfo, PoolPluginsEnvelope } from '../../types.js'
import { STATE_ORDER, pluginTitle } from './model.js'

export interface PoolToolbarProps {
  q: string
  pluginFilter: string
  stateFilter: string
  pluginOptions: { infos: PoolPluginInfo[]; unowned: number }
  locale: Locale
  filteredCount: number
  groupsCount: number
  onQ: (value: string) => void
  onPluginFilter: (value: string) => void
  onStateFilter: (value: string) => void
  onClear: () => void
}

export function PoolToolbar(props: PoolToolbarProps): ReactElement {
  const {
    q,
    pluginFilter,
    stateFilter,
    pluginOptions,
    locale,
    filteredCount,
    groupsCount,
    onQ,
    onPluginFilter,
    onStateFilter,
    onClear,
  } = props
  return h(
    'div',
    { className: 'tg-toolbar' },
    h('input', {
      className: 'tg-input',
      style: { minWidth: '240px' },
      placeholder: t('gateway.pool.search'),
      'aria-label': t('gateway.pool.search'),
      value: q,
      onChange: (ev: { target: { value: string } }) => onQ(ev.target.value),
    }),
    h(
      'select',
      {
        className: 'tg-select',
        'aria-label': t('gateway.pool.filterPlugin'),
        title: t('gateway.pool.filterPlugin'),
        value: pluginFilter,
        onChange: (ev: { target: { value: string } }) => onPluginFilter(ev.target.value),
      },
      h(
        'option',
        { key: 'all', value: '' },
        `${t('gateway.pool.filterPlugin')}: ${t('gateway.pool.all')}`,
      ),
      pluginOptions.infos.map((p) =>
        h(
          'option',
          { key: p.pluginId, value: p.pluginId },
          t('gateway.pool.pluginOption', {
            title: pluginTitle(p, p.pluginId, locale),
            count: p.toolCount,
          }),
        ),
      ),
      pluginOptions.unowned > 0
        ? h(
            'option',
            { key: UNOWNED_GROUP_KEY, value: UNOWNED_GROUP_KEY },
            t('gateway.pool.pluginOption', {
              title: t('gateway.pool.unownedPlugin'),
              count: pluginOptions.unowned,
            }),
          )
        : null,
    ),
    h(
      'select',
      {
        className: 'tg-select',
        'aria-label': t('gateway.pool.filterState'),
        title: t('gateway.pool.filterState'),
        value: stateFilter,
        onChange: (ev: { target: { value: string } }) => onStateFilter(ev.target.value),
      },
      h(
        'option',
        { key: 'all', value: '' },
        `${t('gateway.pool.filterState')}: ${t('gateway.pool.all')}`,
      ),
      STATE_ORDER.map((s) => h('option', { key: s, value: s }, t(`gateway.pool.state.${s}`))),
    ),
    q !== '' || stateFilter !== '' || pluginFilter !== ''
      ? h(Button, { variant: 'ghost', onClick: onClear }, t('gateway.pool.clearFilters'))
      : null,
    h(
      'span',
      { className: 'tg-muted' },
      t('gateway.pool.totalSummary', { tools: filteredCount, plugins: groupsCount }),
    ),
  )
}

export function PoolCatalogBar(props: { plugins: PoolPluginsEnvelope }): ReactElement {
  const { plugins } = props
  return h(
    'div',
    {
      className: 'tg-pool-catalog-bar',
      title: t('gateway.pool.catalog.sources', {
        sources: plugins.sources.length > 0 ? plugins.sources.join(' · ') : '—',
      }),
    },
    h(
      'span',
      { className: 'tg-pool-catalog-summary' },
      plugins.supported
        ? t('gateway.pool.catalog.summary', {
            installed: plugins.hostPluginInstalled,
            active: plugins.hostPluginActive,
            total: plugins.hostPluginTotal,
          })
        : t('gateway.pool.catalog.unsupported'),
    ),
    plugins.supported && plugins.sources.length > 0
      ? h(
          'span',
          { className: 'tg-pool-catalog-sources' },
          t('gateway.pool.catalog.sources', { sources: plugins.sources.join(' · ') }),
        )
      : null,
  )
}

export function PoolGroupControls(props: {
  hasGroups: boolean
  onExpandAll: () => void
  onCollapseAll: () => void
}): ReactElement | null {
  if (!props.hasGroups) return null
  return h(
    'div',
    { className: 'tg-toolbar tg-pool-group-controls' },
    h(Button, { variant: 'ghost', onClick: props.onExpandAll }, t('gateway.pool.group.expandAll')),
    h(
      Button,
      { variant: 'ghost', onClick: props.onCollapseAll },
      t('gateway.pool.group.collapseAll'),
    ),
  )
}

export function PoolNeedSession(props: {
  hasSession: boolean
  defaultSessionIdx?: string
  onPickSession?: () => void
}): ReactElement | null {
  if (props.hasSession) return null
  return h(
    'div',
    { className: 'tg-toolbar' },
    h('span', { className: 'tg-muted' }, t('gateway.pool.needSession')),
    props.defaultSessionIdx && props.onPickSession
      ? h(
          Button,
          { variant: 'default', onClick: props.onPickSession },
          t('gateway.pool.pickSession', { idx: props.defaultSessionIdx }),
        )
      : null,
  )
}
