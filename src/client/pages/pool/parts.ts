/** v1.35：工具池页行与插件分组展示域（从 pages/Pool.ts 拆分）：无状态展示组件，数据与动作由页面注入。 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { reasonLabel } from '../../i18n/reasons.js'
import { Badge, Button } from '../../ui.js'
import type { Locale } from '../../i18n/dict.js'
import type { PoolEntry } from '../../types.js'
import type { PoolGroup } from '../../pool-groups.js'
import {
  localizedPluginText,
  originKind,
  pluginTitle,
  stateKind,
  type ActionKind,
} from './model.js'

export interface PoolRowProps {
  e: PoolEntry
  index: number
  focusedRowRef: (index: number, el: HTMLTableRowElement | null) => void
  onRowKeyDown: (ev: { key: string; preventDefault: () => void }, index: number) => void
  onExplain: (tool: string) => void
  onAudit?: (tool: string) => void
  busy: string | null
  hasSession: boolean
  onConfirm: (action: { kind: ActionKind; tool: string }) => void
}

export function PoolRow(props: PoolRowProps): ReactElement {
  const { e, index, focusedRowRef, onExplain, onAudit, busy, hasSession, onConfirm, onRowKeyDown } =
    props
  const i = index
  return h(
    'tr',
    {
      tabIndex: 0,
      ref: (el: HTMLTableRowElement | null) => focusedRowRef(i, el),
      onKeyDown: (ev: { key: string; preventDefault: () => void }) => onRowKeyDown(ev, i),
    },
    h(
      'td',
      null,
      h('strong', { title: e.name }, e.name),
      e.managed
        ? null
        : h(
            'span',
            { className: 'tg-muted', title: t('gateway.pool.inferredTitle') },
            ` · ${t(e.inferred ? 'gateway.pool.inferred' : 'gateway.pool.unmanaged')}`,
          ),
    ),
    h(
      'td',
      null,
      h(
        Badge,
        {
          kind: stateKind(e.state),
          title: e.deniedBy === 'workspace' ? reasonLabel('WORKSPACE_DENIED') : undefined,
        },
        t(`gateway.pool.state.${e.state}`),
      ),
    ),
    h(
      'td',
      { title: e.tags.length > 0 ? e.tags.join(', ') : undefined },
      e.tags.length > 0 ? e.tags.join(', ') : '—',
    ),
    h('td', null, e.tokens === null ? '—' : String(e.tokens)),
    h(
      'td',
      null,
      e.available
        ? h(Badge, { kind: 'success' }, t('gateway.overview.capOn'))
        : h(Badge, { kind: 'warning' }, e.reasonCode ? reasonLabel(e.reasonCode) : 'unavailable'),
    ),
    h(
      'td',
      null,
      h(
        'div',
        { className: 'tg-row-actions' },
        h(
          Button,
          { key: 'why', variant: 'ghost', onClick: () => onExplain(e.name) },
          t('gateway.action.why'),
        ),
        onAudit
          ? h(
              Button,
              {
                key: 'audit',
                variant: 'ghost',
                onClick: () => onAudit?.(e.name),
              },
              t('gateway.pool.audit'),
            )
          : null,
        e.state !== 'active' && e.state !== 'denied'
          ? h(
              Button,
              {
                key: 'unlock',
                variant: 'default',
                disabled: busy !== null || !hasSession,
                onClick: () => onConfirm({ kind: 'unlock', tool: e.name }),
              },
              t('gateway.action.unlock'),
            )
          : null,
        e.state === 'denied' && e.deniedBy !== 'workspace'
          ? h(
              Button,
              {
                key: 'undeny',
                variant: 'default',
                disabled: busy !== null || !hasSession,
                onClick: () => onConfirm({ kind: 'undeny', tool: e.name }),
              },
              t('gateway.action.undeny'),
            )
          : null,
        e.state !== 'denied'
          ? h(
              Button,
              {
                key: 'deny',
                variant: 'ghost',
                disabled: busy !== null || !hasSession,
                onClick: () => onConfirm({ kind: 'deny', tool: e.name }),
              },
              t('gateway.action.deny'),
            )
          : null,
      ),
    ),
  )
}

export interface PoolGroupSectionProps {
  g: PoolGroup
  open: boolean
  locale: Locale
  onToggle: (key: string) => void
  renderRow: (e: PoolEntry) => ReactElement
}

export function PoolGroupSection(props: PoolGroupSectionProps): ReactElement {
  const { g, open, locale, onToggle, renderRow } = props
  const panelId = `tg-pool-group-${g.pluginId === null ? 'unowned' : g.pluginId.replace(/[^A-Za-z0-9_-]/g, '_')}`
  const plugin = g.plugin
  const fallback = g.pluginId ?? t('gateway.pool.unownedPlugin')
  const label = pluginTitle(plugin, fallback, locale)
  const packageLabel =
    plugin && label !== plugin.pluginId && g.pluginId !== null ? g.pluginId : undefined
  const description = localizedPluginText(plugin?.description, locale)
  const monogram = (label || g.pluginId || '?').trim().charAt(0).toUpperCase() || '?'
  const statusBadge =
    plugin && plugin.phase === 'failed'
      ? h(Badge, { kind: 'danger' }, t('gateway.pool.plugin.failed'))
      : plugin && !plugin.enabled
        ? h(Badge, { kind: 'warning' }, t('gateway.pool.plugin.disabled'))
        : null
  return h(
    'section',
    {
      className: 'tg-pool-group',
      'data-plugin-id': g.pluginId ?? '',
      'data-plugin-origin': plugin?.origin ?? '',
      'data-plugin-phase': plugin?.phase ?? '',
    },
    h(
      'div',
      { className: 'tg-pool-group-head' },
      h(
        'button',
        {
          type: 'button',
          className: 'tg-group-toggle tg-pool-group-toggle',
          'aria-expanded': open ? 'true' : 'false',
          'aria-controls': panelId,
          title: open ? t('gateway.pool.group.collapse') : t('gateway.pool.group.expand'),
          onClick: () => onToggle(g.key),
        },
        h(
          'svg',
          {
            className: `tg-caret${open ? ' tg-caret--open' : ''}`,
            width: 12,
            height: 12,
            viewBox: '0 0 12 12',
            'aria-hidden': 'true',
          },
          h('path', { d: 'M3 2l6 4-6 4z', fill: 'currentColor' }),
        ),
        g.pluginId !== null
          ? h(
              'span',
              { className: 'tg-plugin-mark', 'aria-hidden': 'true' },
              plugin?.icon
                ? h('img', {
                    className: 'tg-plugin-icon',
                    src: plugin.icon,
                    alt: '',
                    width: 20,
                    height: 20,
                    loading: 'lazy',
                    decoding: 'async',
                  })
                : h('span', { className: 'tg-plugin-monogram' }, monogram),
            )
          : null,
        h(
          'span',
          { className: 'tg-pool-group-text' },
          h(
            'span',
            { className: 'tg-pool-group-titleline' },
            h('strong', { className: 'tg-pool-group-name', title: label }, label),
            packageLabel
              ? h('span', { className: 'tg-plugin-package', title: packageLabel }, packageLabel)
              : null,
            plugin?.version
              ? h('span', { className: 'tg-plugin-version' }, `v${plugin.version}`)
              : null,
            plugin
              ? h(
                  Badge,
                  { kind: originKind(plugin.origin) },
                  t(`gateway.pool.origin.${plugin.origin}`),
                )
              : null,
            statusBadge,
          ),
          description
            ? h('span', { className: 'tg-plugin-desc', title: description }, description)
            : null,
        ),
        h(Badge, { kind: 'muted' }, t('gateway.pool.group.count', { count: g.entries.length })),
      ),
      h(
        'div',
        { className: 'tg-pool-group-badges' },
        g.counts.active > 0
          ? h(
              Badge,
              { kind: 'success' },
              t('gateway.pool.group.active', { count: g.counts.active }),
            )
          : null,
        g.counts.suspended > 0
          ? h(
              Badge,
              { kind: 'warning' },
              t('gateway.pool.group.suspended', { count: g.counts.suspended }),
            )
          : null,
        g.counts.denied > 0
          ? h(Badge, { kind: 'danger' }, t('gateway.pool.group.denied', { count: g.counts.denied }))
          : null,
      ),
    ),
    open
      ? h(
          'div',
          {
            id: panelId,
            className: 'tg-table-wrap tg-pool-group-table',
            tabIndex: 0,
            role: 'region',
            'aria-label': label,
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
                h('th', null, t('gateway.pool.col.name')),
                h('th', null, t('gateway.pool.col.state')),
                h('th', null, t('gateway.pool.col.tags')),
                h('th', null, t('gateway.pool.col.tokens')),
                h('th', null, t('gateway.pool.col.availability')),
                h('th', null, t('gateway.pool.col.actions')),
              ),
            ),
            h('tbody', null, g.entries.map(renderRow)),
          ),
        )
      : null,
  )
}
