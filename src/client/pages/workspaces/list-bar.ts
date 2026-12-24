/**
 * v1.30：工作空间列表工具条（从 client/pages/Workspaces.ts 拆分的展示组件）。
 * 负责工作空间 pill 列表（配置/宿主/会话/当前/建议徽标）与宿主同步提示；不持有任何业务状态。
 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Badge, Empty, ErrorBox, Skeleton } from '../../ui.js'
import type { HostWorkspaceSyncInfo, WorkspaceSummary } from '../../types.js'

export interface WorkspaceListBarProps {
  list: WorkspaceSummary[] | null
  listErr: string | null
  selected: string
  currentSessionWs: string
  hostSync: HostWorkspaceSyncInfo | null
  onSwitch: (index: string) => void
  onRetry: () => void
}

export function WorkspaceListBar(props: WorkspaceListBarProps): ReactElement {
  const { list, listErr, selected, currentSessionWs, hostSync } = props
  if (list === null && listErr === null) return h(Skeleton, { cards: 2 })
  if (listErr) return h(ErrorBox, { code: listErr, onRetry: props.onRetry })
  if ((list ?? []).length === 0) return h(Empty, { text: t('gateway.ws.none') })
  return h(
    'div',
    {
      className: 'tg-ws-toolbar',
      role: 'group',
      'aria-label': t('gateway.tab.workspaces'),
    },
    (list ?? []).map((w) =>
      h(
        'button',
        {
          key: w.index,
          type: 'button',
          className: 'tg-ws-pill',
          'aria-pressed': w.index === selected,
          title: w.hostWorkspace ? `${w.hostWorkspace.title} · ${w.pathTail}` : w.pathTail,
          onClick: () => props.onSwitch(w.index),
        },
        h('span', null, `${w.index} · ${w.hostWorkspace?.title || w.pathTail || '—'}`),
        h(
          Badge,
          { kind: w.configured ? 'success' : 'muted' },
          w.configured ? t('gateway.ws.configured') : t('gateway.ws.unconfigured'),
        ),
        w.hostWorkspace
          ? h(
              Badge,
              {
                kind: 'info',
                title: t('gateway.ws.hostWorkspaceTitle', {
                  id: w.hostWorkspace.id,
                  sessions: w.hostWorkspace.sessionCount,
                }),
              },
              t('gateway.ws.hostWorkspace'),
            )
          : null,
        w.sessionCount > 0
          ? h(Badge, { kind: 'muted' }, t('gateway.ws.sessionCount', { count: w.sessionCount }))
          : null,
        currentSessionWs === w.index ? h(Badge, { kind: 'info' }, t('gateway.ws.current')) : null,
        w.pendingSuggestions > 0 ? h(Badge, { kind: 'info' }, `+${w.pendingSuggestions}`) : null,
      ),
    ),
    hostSync
      ? h(
          'span',
          {
            className: 'tg-muted tg-ws-hostsync',
            'data-ws-hostsync': hostSync.supported ? 'supported' : 'unsupported',
          },
          hostSync.supported
            ? t('gateway.ws.hostSync.supported', { count: hostSync.synced })
            : t('gateway.ws.hostSync.unsupported'),
        )
      : null,
  )
}
