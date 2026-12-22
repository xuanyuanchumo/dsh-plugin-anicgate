/** 工具池页：搜索 / 状态筛选 / 按插件分组收纳 / 分页 / 行操作（解锁、禁用、取消禁用、为什么、审计联动）。 */
import { h, memo, useE, useM, useR, useS, type ReactElement } from '../react.js'
import { getLocale, t } from '../i18n/dict.js'
import type { Locale } from '../i18n/dict.js'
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
import {
  buildPoolGroups,
  filterPoolEntries,
  UNOWNED_GROUP_KEY,
  type PoolGroup,
} from '../pool-groups.js'
import type {
  LocalizedPluginText,
  ManualResult,
  PoolEntry,
  PoolPluginInfo,
  PoolPluginsEnvelope,
  ToolExplain,
} from '../types.js'

const STATE_ORDER = ['active', 'manual', 'suspended', 'denied', 'absent'] as const

function stateKind(state: PoolEntry['state']): BadgeKind {
  if (state === 'active') return 'success'
  if (state === 'suspended') return 'warning'
  if (state === 'denied') return 'danger'
  if (state === 'manual') return 'info'
  return 'muted'
}

function localizedPluginText(text: LocalizedPluginText | undefined, locale: Locale): string {
  if (!text) return ''
  return (locale === 'en' ? (text.en ?? text.zh) : (text.zh ?? text.en)) ?? ''
}

function pluginTitle(plugin: PoolPluginInfo | undefined, fallback: string, locale: Locale): string {
  const title = localizedPluginText(plugin?.title, locale)
  return title || fallback
}

function originKind(origin: PoolPluginInfo['origin']): BadgeKind {
  if (origin === 'official') return 'info'
  if (origin === 'installed') return 'success'
  if (origin === 'preset') return 'muted'
  return 'warning'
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
  const [plugins, setPlugins] = useS<PoolPluginsEnvelope | null>(null)
  const [error, setError] = useS<string | null>(null)
  const [q, setQ] = useS('')
  const [stateFilter, setStateFilter] = useS('')
  const [pluginFilter, setPluginFilter] = useS('')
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
  const pluginsSigRef = useR('')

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
    // v1.19：插件目录与工具列表并发获取；目录失败/旧宿主不支持时静默降级，不影响工具池展示。
    apiGet<PoolPluginsEnvelope>(`${API.poolPlugins}?${params.toString()}`, { signal: ctrl.signal })
      .then((env) => {
        const sig = JSON.stringify(env)
        if (sig !== pluginsSigRef.current) {
          pluginsSigRef.current = sig
          setPlugins(env)
        }
      })
      .catch((err) => {
        if (!isAborted(err)) {
          if (pluginsSigRef.current !== '') {
            pluginsSigRef.current = ''
            setPlugins(null)
          }
        }
      })
    return () => ctrl.abort()
  }, [props.refreshKey, props.sessionIdx, localKey])

  const pluginMap = useM<Map<string, PoolPluginInfo>>(() => {
    const map = new Map<string, PoolPluginInfo>()
    for (const p of plugins?.plugins ?? []) map.set(p.pluginId, p)
    return map
  }, [plugins])

  const filtered = useM(() => {
    const list = filterPoolEntries(entries ?? [], pluginMap, {
      q,
      state: stateFilter,
      pluginKey: pluginFilter,
    })
    return list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }, [entries, pluginMap, q, stateFilter, pluginFilter])

  const groups = useM(() => buildPoolGroups(filtered, pluginMap), [filtered, pluginMap])

  // 插件筛选下拉：只列出当前工具池中实际出现归属的插件 + 未归属，避免选择 0 工具插件得到空白页。
  const pluginOptions = useM(() => {
    const ids = new Set<string>()
    let unowned = 0
    for (const entry of entries ?? []) {
      const id = typeof entry.pluginId === 'string' ? entry.pluginId.trim() : ''
      if (id !== '') ids.add(id)
      else unowned += 1
    }
    const infos = [...ids]
      .map(
        (id): PoolPluginInfo =>
          pluginMap.get(id) ?? {
            pluginId: id,
            title: { en: id },
            enabled: true,
            phase: null,
            origin: 'runtime',
            installed: false,
            toolCount: 0,
            availableCount: 0,
            managedCount: 0,
          },
      )
      .sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0))
    return { infos, unowned }
  }, [entries, pluginMap])

  useE(() => {
    if (pluginFilter === '') return
    const valid =
      pluginFilter === UNOWNED_GROUP_KEY
        ? pluginOptions.unowned > 0
        : pluginOptions.infos.some((p) => p.pluginId === pluginFilter)
    if (!valid) setPluginFilter('')
  }, [pluginFilter, pluginOptions])
  // v1.17：分页以“插件分组”为单位，避免同组工具被页码拆散；单组过长时在组内滚动区完整可达。
  const slice = useM(() => paginate(groups, page, pageSize), [groups, page, pageSize])

  useE(() => {
    if (page !== slice.page) setPage(slice.page)
  }, [page, slice.page])

  useE(() => {
    setCollapsed({})
    setPage(1)
  }, [q, stateFilter, pluginFilter])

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

  const locale = getLocale()

  const renderGroup = (g: PoolGroup): ReactElement => {
    const open = openByKey.get(g.key) === true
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
        key: g.key,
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
            'aria-label': t('gateway.pool.filterPlugin'),
            title: t('gateway.pool.filterPlugin'),
            value: pluginFilter,
            onChange: (ev: { target: { value: string } }) => setPluginFilter(ev.target.value),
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
            onChange: (ev: { target: { value: string } }) => setStateFilter(ev.target.value),
          },
          h(
            'option',
            { key: 'all', value: '' },
            `${t('gateway.pool.filterState')}: ${t('gateway.pool.all')}`,
          ),
          STATE_ORDER.map((s) => h('option', { key: s, value: s }, t(`gateway.pool.state.${s}`))),
        ),
        q !== '' || stateFilter !== '' || pluginFilter !== ''
          ? h(
              Button,
              {
                variant: 'ghost',
                onClick: () => {
                  setQ('')
                  setStateFilter('')
                  setPluginFilter('')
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
      plugins !== null
        ? h(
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
        : null,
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
