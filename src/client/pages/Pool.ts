/** 工具池页：搜索 / 状态筛选 / 按插件分组收纳 / 分页 / 行操作（解锁、禁用、取消禁用、为什么、审计联动）。 */
import { h, memo, useE, useM, useR, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { reasonLabel } from '../i18n/reasons.js'
import { API, apiGet, apiWrite, errorText, isAborted } from '../api.js'
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  Empty,
  ErrorBox,
  Pagination,
  Skeleton,
  type BadgeKind,
  type ToastMessage,
} from '../ui.js'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, paginate } from '../pagination.js'
import { ExplainDrawer, type ExplainAction } from '../drawer.js'
import { buildPoolGroups, type PoolGroup } from '../pool-groups.js'
import type { ManualResult, PoolEntry, ToolExplain } from '../types.js'

const STATE_ORDER = ['active', 'manual', 'suspended', 'denied', 'absent'] as const

function stateKind(state: PoolEntry['state']): BadgeKind {
  if (state === 'active') return 'success'
  if (state === 'suspended') return 'warning'
  if (state === 'denied') return 'danger'
  if (state === 'manual') return 'info'
  return 'muted'
}

type ActionKind = 'unlock' | 'deny' | 'undeny'

function PoolPageImpl(props: {
  refreshKey: number
  sessionIdx: string
  defaultSessionIdx?: string
  onPickSession?: () => void
  onOpenAudit?: (tool?: string) => void
  onOpenWorkspaces?: () => void
  notify: (kind: ToastMessage['kind'], text: string) => void
}): ReactElement {
  const [entries, setEntries] = useS<PoolEntry[] | null>(null)
  const [error, setError] = useS<string | null>(null)
  const [q, setQ] = useS('')
  const [stateFilter, setStateFilter] = useS('')
  const [collapsed, setCollapsed] = useS<Record<string, boolean>>({})
  const [page, setPage] = useS(1)
  const [pageSize, setPageSize] = useS<number>(DEFAULT_PAGE_SIZE)
  const [localKey, setLocalKey] = useS(0)
  const [busy, setBusy] = useS<string | null>(null)
  const [confirm, setConfirm] = useS<{ kind: ActionKind; tool: string } | null>(null)
  const [drawer, setDrawer] = useS<{
    tool: string
    loading: boolean
    error: string | null
    explain: ToolExplain | null
  } | null>(null)
  const requestSeq = useR(0)
  const explainCtrlRef = useR<AbortController | null>(null)
  const busyRef = useR(false)
  const rowRefs = useR<Map<number, HTMLTableRowElement>>(new Map())
  const entriesSigRef = useR('')

  useE(() => {
    const ctrl = new AbortController()
    const params = new URLSearchParams({ limit: '500' })
    if (props.sessionIdx !== '') params.set('session', props.sessionIdx)
    apiGet<PoolEntry[]>(`${API.pool}?${params.toString()}`, { signal: ctrl.signal })
      .then((list) => {
        const sig = JSON.stringify(list)
        if (sig !== entriesSigRef.current) {
          entriesSigRef.current = sig
          setEntries(list)
        }
        setError(null)
      })
      .catch((err) => {
        if (!isAborted(err)) setError(errorText(err).code)
      })
    return () => ctrl.abort()
  }, [props.refreshKey, props.sessionIdx, localKey])

  const filtered = useM(() => {
    const needle = q.trim().toLowerCase()
    const list = (entries ?? []).filter((e) => {
      if (stateFilter !== '' && e.state !== stateFilter) return false
      if (needle === '') return true
      return (
        e.name.toLowerCase().includes(needle) ||
        (e.pluginId ?? '').toLowerCase().includes(needle) ||
        e.tags.some((tag) => tag.toLowerCase().includes(needle))
      )
    })
    return list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }, [entries, q, stateFilter])

  const groups = useM(() => buildPoolGroups(filtered), [filtered])
  // v1.17：分页以“插件分组”为单位，避免同组工具被页码拆散；单组过长时在组内滚动区完整可达。
  const slice = useM(() => paginate(groups, page, pageSize), [groups, page, pageSize])

  useE(() => {
    if (page !== slice.page) setPage(slice.page)
  }, [page, slice.page])

  useE(() => {
    setCollapsed({})
    setPage(1)
  }, [q, stateFilter])

  const openByKey = useM(() => {
    const map = new Map<string, boolean>()
    for (const g of slice.items) map.set(g.key, !collapsed[g.key])
    return map
  }, [slice, collapsed])

  const visibleRows = useM(() => {
    const rows: PoolEntry[] = []
    for (const g of slice.items) if (openByKey.get(g.key)) rows.push(...g.entries)
    return rows
  }, [slice, openByKey])

  const rowIndex = useM(() => {
    const map = new Map<string, number>()
    visibleRows.forEach((e, i) => map.set(e.name, i))
    return map
  }, [visibleRows])

  const toggleGroup = (key: string): void => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const expandAll = (): void => setCollapsed({})
  const collapseAll = (): void => {
    const next: Record<string, boolean> = {}
    for (const g of groups) next[g.key] = true
    setCollapsed(next)
  }

  const refresh = (): void => setLocalKey((k) => k + 1)

  const closeDrawer = (): void => {
    // v1.10：关闭/切换会话时使在途 explain 请求失效，防止迟到响应重新打开抽屉
    requestSeq.current += 1
    explainCtrlRef.current?.abort()
    explainCtrlRef.current = null
    setDrawer(null)
  }

  useE(() => {
    closeDrawer()
    return () => {
      requestSeq.current += 1
      explainCtrlRef.current?.abort()
      explainCtrlRef.current = null
    }
  }, [props.sessionIdx])

  const openExplain = (tool: string): void => {
    if (props.sessionIdx === '') {
      props.notify('error', t('gateway.pool.needSession'))
      return
    }
    explainCtrlRef.current?.abort()
    const ctrl = new AbortController()
    explainCtrlRef.current = ctrl
    const seq = requestSeq.current + 1
    requestSeq.current = seq
    setDrawer({ tool, loading: true, error: null, explain: null })
    apiGet<ToolExplain>(
      `${API.explain}?session=${encodeURIComponent(props.sessionIdx)}&tool=${encodeURIComponent(tool)}`,
      { signal: ctrl.signal },
    )
      .then((ex) => {
        if (requestSeq.current === seq && !ctrl.signal.aborted)
          setDrawer({ tool, loading: false, error: null, explain: ex })
      })
      .catch((err) => {
        if (requestSeq.current === seq && !ctrl.signal.aborted)
          setDrawer({ tool, loading: false, error: errorText(err).code, explain: null })
      })
  }

  const runAction = (kind: ActionKind, tool: string): void => {
    if (busyRef.current) return
    if (props.sessionIdx === '') {
      props.notify('error', t('gateway.pool.needSession'))
      return
    }
    busyRef.current = true
    setBusy(`${kind}:${tool}`)
    const path = kind === 'unlock' ? API.unlock : kind === 'deny' ? API.deny : API.undeny
    apiWrite<ManualResult>('POST', path, { session: props.sessionIdx, tool })
      .then((res) => {
        if (res.ok) {
          const key =
            kind === 'unlock'
              ? 'gateway.pool.unlock.done'
              : kind === 'deny'
                ? 'gateway.pool.deny.done'
                : 'gateway.pool.undeny.done'
          props.notify('success', t(key, { tool }))
          refresh()
          if (drawer !== null) closeDrawer()
        } else {
          props.notify('error', reasonLabel(res.code ?? 'GW-E-501'))
        }
      })
      .catch((err) => props.notify('error', reasonLabel(errorText(err).code)))
      .finally(() => {
        busyRef.current = false
        setBusy(null)
      })
  }

  const confirmText = confirm
    ? confirm.kind === 'unlock'
      ? t('gateway.pool.unlockConfirm', { tool: confirm.tool })
      : confirm.kind === 'deny'
        ? t('gateway.pool.denyConfirm', { tool: confirm.tool })
        : t('gateway.pool.undenyConfirm', { tool: confirm.tool })
    : ''

  const drawerActions: ExplainAction[] = []
  if (drawer?.explain) {
    const ex = drawer.explain
    const entry = entries?.find((e) => e.name === ex.tool)
    const wsDenied = ex.blocked?.code === 'WORKSPACE_DENIED' || entry?.deniedBy === 'workspace'
    const wsBlocked = wsDenied || ex.blocked?.code === 'WORKSPACE_SCOPE_BLOCKED'
    if (ex.state !== 'active' && ex.state !== 'denied' && !wsBlocked)
      drawerActions.push({
        label: t('gateway.action.unlock'),
        variant: 'primary',
        onClick: () => {
          closeDrawer()
          setConfirm({ kind: 'unlock', tool: ex.tool })
        },
      })
    if (ex.state === 'denied' && !wsDenied)
      drawerActions.push({
        label: t('gateway.action.undeny'),
        onClick: () => {
          closeDrawer()
          setConfirm({ kind: 'undeny', tool: ex.tool })
        },
      })
    else if (ex.state !== 'denied')
      drawerActions.push({
        label: t('gateway.action.deny'),
        variant: 'danger',
        onClick: () => {
          closeDrawer()
          setConfirm({ kind: 'deny', tool: ex.tool })
        },
      })
  }

  const moveFocus = (index: number, delta: number): void => {
    const next = index + delta
    if (next < 0 || next >= visibleRows.length) return
    const el = rowRefs.current.get(next)
    if (el) el.focus()
  }

  const renderRow = (e: PoolEntry): ReactElement => {
    const i = rowIndex.get(e.name) ?? 0
    return h(
      'tr',
      {
        key: e.name,
        tabIndex: 0,
        ref: (el: HTMLTableRowElement | null) => {
          if (el) rowRefs.current.set(i, el)
          else rowRefs.current.delete(i)
        },
        onKeyDown: (ev: { key: string; preventDefault: () => void }) => {
          if (ev.key === 'ArrowDown') {
            ev.preventDefault()
            moveFocus(i, 1)
          } else if (ev.key === 'ArrowUp') {
            ev.preventDefault()
            moveFocus(i, -1)
          } else if (ev.key === 'Enter') {
            ev.preventDefault()
            openExplain(e.name)
          }
        },
      },
      h(
        'td',
        null,
        h('strong', { title: e.name }, e.name),
        e.managed
          ? null
          : h('span', { className: 'tg-muted' }, ` · ${t('gateway.pool.unmanaged')}`),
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
            { key: 'why', variant: 'ghost', onClick: () => openExplain(e.name) },
            t('gateway.action.why'),
          ),
          props.onOpenAudit
            ? h(
                Button,
                {
                  key: 'audit',
                  variant: 'ghost',
                  onClick: () => props.onOpenAudit?.(e.name),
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
                  disabled: busy !== null || props.sessionIdx === '',
                  onClick: () => setConfirm({ kind: 'unlock', tool: e.name }),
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
                  disabled: busy !== null || props.sessionIdx === '',
                  onClick: () => setConfirm({ kind: 'undeny', tool: e.name }),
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
                  disabled: busy !== null || props.sessionIdx === '',
                  onClick: () => setConfirm({ kind: 'deny', tool: e.name }),
                },
                t('gateway.action.deny'),
              )
            : null,
        ),
      ),
    )
  }

  const renderGroup = (g: PoolGroup): ReactElement => {
    const open = openByKey.get(g.key) === true
    const panelId = `tg-pool-group-${g.pluginId === null ? 'unowned' : g.pluginId.replace(/[^A-Za-z0-9_-]/g, '_')}`
    const label = g.pluginId ?? t('gateway.pool.unownedPlugin')
    return h(
      'section',
      {
        key: g.key,
        className: 'tg-pool-group',
        'data-plugin-id': g.pluginId ?? '',
      },
      h(
        'div',
        { className: 'tg-pool-group-head' },
        h(
          'button',
          {
            type: 'button',
            className: 'tg-group-toggle',
            'aria-expanded': open ? 'true' : 'false',
            'aria-controls': panelId,
            title: open ? t('gateway.pool.group.collapse') : t('gateway.pool.group.expand'),
            onClick: () => toggleGroup(g.key),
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
          h('strong', { className: 'tg-pool-group-name', title: g.pluginId ?? undefined }, label),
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
            ? h(
                Badge,
                { kind: 'danger' },
                t('gateway.pool.group.denied', { count: g.counts.denied }),
              )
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

  return h(
    'div',
    null,
    h(
      Card,
      {
        title: t('gateway.tab.pool'),
        actions:
          props.onOpenAudit || props.onOpenWorkspaces
            ? [
                props.onOpenWorkspaces
                  ? h(
                      Button,
                      { key: 'ws', variant: 'ghost', onClick: props.onOpenWorkspaces },
                      t('gateway.pool.openWorkspaces'),
                    )
                  : null,
                props.onOpenAudit
                  ? h(
                      Button,
                      { key: 'audit', variant: 'ghost', onClick: () => props.onOpenAudit?.() },
                      t('gateway.pool.openAudit'),
                    )
                  : null,
              ]
            : undefined,
      },
      h(
        'div',
        { className: 'tg-toolbar' },
        h('input', {
          className: 'tg-input',
          style: { minWidth: '240px' },
          placeholder: t('gateway.pool.search'),
          'aria-label': t('gateway.pool.search'),
          value: q,
          onChange: (ev: { target: { value: string } }) => setQ(ev.target.value),
        }),
        h(
          'select',
          {
            className: 'tg-select',
            'aria-label': t('gateway.pool.filterState'),
            value: stateFilter,
            onChange: (ev: { target: { value: string } }) => setStateFilter(ev.target.value),
          },
          h(
            'option',
            { key: 'all', value: '' },
            `${t('gateway.pool.filterState')}: ${t('gateway.pool.all')}`,
          ),
          STATE_ORDER.map((s) => h('option', { key: s, value: s }, t(`gateway.pool.state.${s}`))),
        ),
        q !== '' || stateFilter !== ''
          ? h(
              Button,
              {
                variant: 'ghost',
                onClick: () => {
                  setQ('')
                  setStateFilter('')
                },
              },
              t('gateway.pool.clearFilters'),
            )
          : null,
        h(
          'span',
          { className: 'tg-muted' },
          t('gateway.pool.totalSummary', { tools: filtered.length, plugins: groups.length }),
        ),
      ),
      groups.length > 0
        ? h(
            'div',
            { className: 'tg-toolbar tg-pool-group-controls' },
            h(Button, { variant: 'ghost', onClick: expandAll }, t('gateway.pool.group.expandAll')),
            h(
              Button,
              { variant: 'ghost', onClick: collapseAll },
              t('gateway.pool.group.collapseAll'),
            ),
          )
        : null,
      !props.sessionIdx
        ? h(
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
        : null,
      error ? h(ErrorBox, { code: error, onRetry: refresh }) : null,
      entries === null && !error
        ? h(Skeleton, { cards: 2 })
        : filtered.length === 0
          ? h(Empty, { text: t('gateway.pool.empty') })
          : h('div', { className: 'tg-pool-groups' }, slice.items.map(renderGroup)),
      h(Pagination, {
        page: slice.page,
        pageCount: slice.pageCount,
        total: groups.length,
        pageSize,
        pageSizes: PAGE_SIZES,
        summary: t('gateway.pool.group.pager', {
          groups: groups.length,
          page: slice.page,
          pages: slice.pageCount,
          tools: filtered.length,
        }),
        onPageChange: setPage,
        onPageSizeChange: (next: number) => {
          setPageSize(next)
          setPage(1)
        },
      }),
    ),
    confirm
      ? h(ConfirmModal, {
          title:
            confirm.kind === 'unlock'
              ? t('gateway.action.unlock')
              : confirm.kind === 'deny'
                ? t('gateway.action.deny')
                : t('gateway.action.undeny'),
          message: confirmText,
          danger: confirm.kind === 'deny',
          onCancel: () => setConfirm(null),
          onConfirm: () => {
            const target = confirm
            setConfirm(null)
            runAction(target.kind, target.tool)
          },
        })
      : null,
    drawer
      ? h(ExplainDrawer, {
          tool: drawer.tool,
          loading: drawer.loading,
          error: drawer.error,
          explain: drawer.explain,
          actions: drawerActions,
          onClose: closeDrawer,
        })
      : null,
  )
}

export const PoolPage = memo(PoolPageImpl)
