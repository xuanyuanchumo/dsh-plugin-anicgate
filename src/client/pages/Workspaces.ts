/**
 * 工作空间页（v1.3/v1.4）：选择器、继承/自定义、按插件分组三态矩阵（虚拟滚动 + 全键盘）、
 * scope 折叠区、自动拉取建议、本地同构预览（v1.9：150ms 去抖服务端预览 + 本地回退）、粘性保存栏、409/611 处理、草稿期间暂停轮询。
 * v1.36：动作闭包抽至 workspaces/actions.ts，编辑器视图抽至 workspaces/editor.ts，本文件保留状态/Effect/派生与页面编排。
 */
import { h, memo, useE, useM, useR, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, apiPreviewWorkspace, errorText, isAborted, workspacePath } from '../api.js'
import { ConfirmModal, type ToastMessage } from '../ui.js'
import type {
  ConfigEnvelope,
  GatewayStatus,
  HostWorkspaceSyncInfo,
  WorkspaceDetail,
  WorkspaceDetailTool,
  WorkspaceListResponse,
  WorkspacePreview,
  WorkspaceSummary,
} from '../types.js'
import { WorkspaceListBar } from './workspaces/list-bar.js'
import { PROFILE_MAX_DENIED, PROFILE_MAX_PINNED } from '../../shared/limits.js'
import {
  DEFAULT_LIMITS,
  ROW_H,
  VIEWPORT_H,
  cloneDraft,
  cmpStr,
  computePreview,
  countChanges,
  draftFromDetail,
  patchFromDraft,
  type Draft,
  type Limits,
  type VRow,
} from './workspaces/model.js'
import { createWorkspaceActions, type WorkspaceGroup } from './workspaces/actions.js'
import { renderWorkspaceEditor } from './workspaces/editor.js'
import { SessionToolsetsPanel } from './workspaces/session-toolsets.js'

function WorkspacesPageImpl(props: {
  refreshKey: number
  status: GatewayStatus
  notify: (kind: ToastMessage['kind'], text: string) => void
  onNavigate?: (tab: 'pool' | 'session') => void
}): ReactElement {
  const [list, setList] = useS<WorkspaceSummary[] | null>(null)
  const [hostSync, setHostSync] = useS<HostWorkspaceSyncInfo | null>(null)
  const [listErr, setListErr] = useS<string | null>(null)
  const [selected, setSelected] = useS('')
  const [detail, setDetail] = useS<WorkspaceDetail | null>(null)
  const [detailErr, setDetailErr] = useS<string | null>(null)
  const [detailLoading, setDetailLoading] = useS(false)
  const [draft, setDraft] = useS<Draft | null>(null)
  const [baseline, setBaseline] = useS<Draft | null>(null)
  const [baselineRev, setBaselineRev] = useS(0)
  const [conflict, setConflict] = useS<{
    latest: WorkspaceDetail | null
    showDiff: boolean
  } | null>(null)
  const [saving, setSaving] = useS(false)
  const [busySug, setBusySug] = useS<string | null>(null)
  const [localKey, setLocalKey] = useS(0)
  const [limits, setLimits] = useS<Limits>(DEFAULT_LIMITS)
  const [pendingSwitch, setPendingSwitch] = useS<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useS(false)
  const [focusIdx, setFocusIdx] = useS(0)
  const [scrollTop, setScrollTop] = useS(0)
  const [followFocus, setFollowFocus] = useS(true)
  const [serverPreview, setServerPreview] = useS<{ key: string; data: WorkspacePreview } | null>(
    null,
  )
  const listRef = useR<HTMLDivElement | null>(null)
  const loadedRef = useR(false)
  const savingRef = useR(false)
  const busySugRef = useR(false)
  const listSigRef = useR('')
  const detailSigRef = useR('')
  const detailRef = useR<WorkspaceDetail | null>(null)
  detailRef.current = detail
  const conflictRef = useR(false)
  conflictRef.current = conflict !== null

  const dirty = useM(
    () => draft !== null && baseline !== null && JSON.stringify(draft) !== JSON.stringify(baseline),
    [draft, baseline],
  )
  const dirtyRef = useR(dirty)
  dirtyRef.current = dirty
  const selectedRef = useR(selected)
  selectedRef.current = selected
  const changes = useM(() => countChanges(baseline, draft), [baseline, draft])

  const tools = detail?.tools ?? []
  const grouped = useM<WorkspaceGroup[]>(() => {
    const map = new Map<string, WorkspaceDetailTool[]>()
    for (const tool of tools) {
      const key = tool.pluginId ?? ''
      const arr = map.get(key)
      if (arr) arr.push(tool)
      else map.set(key, [tool])
    }
    return Array.from(map.entries())
      .sort((a, b) => cmpStr(a[0] === '' ? '\uffff' : a[0], b[0] === '' ? '\uffff' : b[0]))
      .map(([plugin, items]) => ({
        plugin,
        tools: items.sort((a, b) => cmpStr(a.name, b.name)),
      }))
  }, [tools])

  const pluginIds = useM(() => {
    const set = new Set<string>()
    for (const tool of tools) if (tool.pluginId) set.add(tool.pluginId)
    return Array.from(set).sort()
  }, [tools])
  const allTags = useM(() => Array.from(new Set(tools.flatMap((x) => x.tags))).sort(), [tools])
  const allToolNames = useM(() => tools.map((x) => x.name).sort(), [tools])

  const {
    save,
    switchTo,
    requestSwitch,
    startConfigure,
    deleteWorkspace,
    loadLatest,
    actSuggestion,
    setToolState,
    cycleGroup,
    cycleTool,
    toggleScope,
  } = createWorkspaceActions({
    notify: props.notify,
    limits,
    selected,
    dirty,
    draft,
    detail,
    baselineRev,
    conflict,
    grouped,
    selectedRef,
    savingRef,
    busySugRef,
    detailSigRef,
    setSelected,
    setDetail,
    setDetailErr,
    setBaseline,
    setBaselineRev,
    setDraft,
    setConflict,
    setSaving,
    setBusySug,
    setLocalKey,
    setPendingSwitch,
    setConfirmDelete,
    setFocusIdx,
    setScrollTop,
    setFollowFocus,
  })

  // 限制与 applyMode（来自 /config，失败时用契约默认值）
  useE(() => {
    const ctrl = new AbortController()
    apiGet<ConfigEnvelope>(API.config, { signal: ctrl.signal })
      .then((env) => {
        const c = env.config
        const w = (
          typeof c.workspace === 'object' && c.workspace !== null ? c.workspace : {}
        ) as Record<string, unknown>
        const n = (v: unknown, fb: number): number =>
          typeof v === 'number' && Number.isFinite(v) ? v : fb
        setLimits({
          maxPinned: Math.min(n(w.maxPinnedTools, DEFAULT_LIMITS.maxPinned), PROFILE_MAX_PINNED),
          maxDenied: Math.min(n(w.maxDeniedTools, DEFAULT_LIMITS.maxDenied), PROFILE_MAX_DENIED),
          maxActiveTools: n(c.maxActiveTools, DEFAULT_LIMITS.maxActiveTools),
          maxActiveTokens: n(c.maxActiveTokens, DEFAULT_LIMITS.maxActiveTokens),
          maxBaseTools: n(c.maxBaseTools, DEFAULT_LIMITS.maxBaseTools),
          allowEmptyBase:
            typeof c.allowEmptyBase === 'boolean'
              ? c.allowEmptyBase
              : DEFAULT_LIMITS.allowEmptyBase,
          baseTools: Array.isArray(c.baseTools)
            ? c.baseTools.filter((v): v is string => typeof v === 'string')
            : [],
          applyMode: w.applyMode === 'immediate' ? 'immediate' : 'next-session',
        })
      })
      .catch(() => undefined)
    return () => ctrl.abort()
  }, [])

  // 工作空间列表（草稿期间暂停刷新）
  useE(() => {
    if (dirtyRef.current && loadedRef.current) return
    const ctrl = new AbortController()
    apiGet<WorkspaceListResponse>(API.workspaces, { signal: ctrl.signal })
      .then((res) => {
        loadedRef.current = true
        const workspaces = res.workspaces ?? []
        const sig = JSON.stringify(res)
        if (sig !== listSigRef.current) {
          listSigRef.current = sig
          setList(workspaces)
          setHostSync(res.hostSync ?? { supported: false, synced: 0 })
        }
        setListErr(null)
        setSelected((prev) => {
          if (prev !== '' && workspaces.some((w) => w.index === prev)) return prev
          const cur = props.status.session?.workspace?.index ?? ''
          if (cur !== '' && workspaces.some((w) => w.index === cur)) return cur
          return workspaces[0]?.index ?? ''
        })
      })
      .catch((err) => {
        if (!isAborted(err)) setListErr(errorText(err).code)
      })
    return () => ctrl.abort()
  }, [props.refreshKey, localKey])

  // 详情加载（有草稿或冲突时暂停自动刷新；删除/保存后经 localKey 强制刷新）
  useE(() => {
    if (selected === '') {
      setDetail(null)
      setDraft(null)
      setBaseline(null)
      return
    }
    if ((dirtyRef.current || conflictRef.current) && draft !== null) return
    const ctrl = new AbortController()
    // v1.18：已有当前详情时静默刷新，不打开 loading 态、不先用空骨架替换内容。
    const hadCurrent = detailRef.current !== null && detailRef.current.index === selected
    if (!hadCurrent) setDetailLoading(true)
    apiGet<WorkspaceDetail>(workspacePath(selected), { signal: ctrl.signal })
      .then((d) => {
        if (dirtyRef.current) return
        const sig = JSON.stringify(d)
        if (hadCurrent && sig === detailSigRef.current) {
          setDetailErr(null)
          return
        }
        detailSigRef.current = sig
        setDetail(d)
        setDetailErr(null)
        const base = draftFromDetail(d)
        setBaseline(base)
        setBaselineRev(d.revision)
        setDraft(d.configured ? cloneDraft(base) : null)
      })
      .catch((err) => {
        if (!isAborted(err)) setDetailErr(errorText(err).code)
      })
      .finally(() => {
        if (!hadCurrent) setDetailLoading(false)
      })
    return () => ctrl.abort()
  }, [selected, props.refreshKey, localKey])

  // beforeunload 仅在有草稿时注册
  useE(() => {
    if (!dirty) return
    const handler = (ev: BeforeUnloadEvent): void => {
      ev.preventDefault()
      ev.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const saveRef = useR(save)
  saveRef.current = save
  useE(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (
        (ev.ctrlKey || ev.metaKey) &&
        ev.key.toLowerCase() === 's' &&
        dirty &&
        !saving &&
        conflict === null
      ) {
        ev.preventDefault()
        saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dirty, saving, conflict])

  const rows = useM<VRow[]>(() => {
    const out: VRow[] = []
    for (const g of grouped) {
      out.push({ kind: 'group', plugin: g.plugin, groupSize: g.tools.length })
      for (const tool of g.tools)
        out.push({ kind: 'tool', plugin: g.plugin, groupSize: g.tools.length, tool })
    }
    return out
  }, [grouped])

  const previewKey = useM(
    () => (detail && draft && dirty ? JSON.stringify(patchFromDraft(draft)) : ''),
    [detail, draft, dirty],
  )
  const detailIndex = detail?.index ?? ''
  // v1.9：草稿变化后 150ms 去抖调用服务端 preview（与网关 projectPreview 同源），失败/加载期间回退本地计算
  useE(() => {
    if (detailIndex === '' || previewKey === '' || !draft) return
    let cancelled = false
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      apiPreviewWorkspace<WorkspacePreview>(detailIndex, patchFromDraft(draft), {
        signal: ctrl.signal,
      })
        .then((data) => {
          if (!cancelled) setServerPreview({ key: previewKey, data })
        })
        .catch((err) => {
          if (!cancelled && !isAborted(err)) setServerPreview(null)
        })
    }, 150)
    return () => {
      cancelled = true
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [previewKey, detailIndex])

  const localPreview = useM<WorkspacePreview | null>(() => {
    if (!detail) return null
    if (!draft || !dirty) return detail.preview
    return computePreview(detail, draft, limits)
  }, [detail, draft, limits, dirty])
  const preview =
    serverPreview !== null && serverPreview.key === previewKey ? serverPreview.data : localPreview

  // v1.10：虚拟窗口在键盘/焦点导航时跟随焦点，鼠标滚轮滚动时以滚动位置为准，避免 focusIdx=0 锁死窗口
  const visibleCount = Math.ceil(VIEWPORT_H / ROW_H) + 10
  const maxStart = Math.max(0, rows.length - visibleCount)
  const baseStart = Math.max(0, Math.min(Math.floor(scrollTop / ROW_H) - 5, maxStart))
  const start = followFocus ? Math.max(0, Math.min(focusIdx - 3, maxStart)) : baseStart
  const end = Math.min(rows.length, start + visibleCount)

  useE(() => {
    if (!followFocus) return
    const el = listRef.current?.querySelector(
      `[data-row-index="${focusIdx}"]`,
    ) as HTMLElement | null
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
    if (
      el &&
      typeof document !== 'undefined' &&
      document.activeElement !== el &&
      typeof el.focus === 'function'
    ) {
      const list = listRef.current
      if (list && list.contains(document.activeElement)) el.focus()
    }
  }, [focusIdx, followFocus])

  const onListKeyDown = (ev: {
    key: string
    shiftKey: boolean
    preventDefault: () => void
  }): void => {
    if (rows.length === 0 || draft === null) return
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      setFollowFocus(true)
      setFocusIdx((i) => Math.min(rows.length - 1, i + 1))
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      setFollowFocus(true)
      setFocusIdx((i) => Math.max(0, i - 1))
    } else if (ev.key === ' ' || ev.key === 'Enter') {
      const row = rows[focusIdx]
      if (!row) return
      ev.preventDefault()
      // inherit 模式下工具编辑被忽略：键盘操作也不改变隐藏草稿
      if (draft.mode !== 'custom') return
      if (row.kind === 'group') {
        cycleGroup(row.plugin)
      } else if (row.tool) {
        cycleTool(row.tool.name, ev.shiftKey ? -1 : 1)
      }
    }
  }

  const degraded = props.status.gateway.workspaces?.degraded ?? null
  const currentSessionWs = props.status.session?.workspace?.index ?? ''
  const editing = draft !== null

  const listArea = h(WorkspaceListBar, {
    list,
    listErr,
    selected,
    currentSessionWs,
    hostSync,
    onSwitch: requestSwitch,
    onRetry: () => setLocalKey((k) => k + 1),
  })

  const editor = renderWorkspaceEditor({
    props,
    selected,
    detailErr,
    detail,
    detailLoading,
    editing,
    degraded,
    draft,
    baseline,
    conflict,
    dirty,
    saving,
    busySug,
    changes,
    limits,
    preview,
    rows,
    start,
    end,
    focusIdx,
    grouped,
    pluginIds,
    allToolNames,
    allTags,
    listRef,
    setFocusIdx,
    setFollowFocus,
    cycleGroup,
    setToolState,
    actSuggestion,
    setDraft,
    toggleScope,
    setScrollTop,
    onListKeyDown,
    setConfirmDelete,
    setConflict,
    setLocalKey,
    save,
    loadLatest,
    startConfigure,
  })

  return h(
    'div',
    null,
    listArea,
    degraded
      ? h('div', { className: 'tg-banner', role: 'status' }, t(`gateway.wsDegraded.${degraded}`))
      : null,
    editor as never,
    selected !== ''
      ? (h(SessionToolsetsPanel, {
          workspaceIndex: selected,
          refreshKey: props.refreshKey + localKey,
          notify: props.notify,
        }) as never)
      : null,
    pendingSwitch !== null
      ? h(ConfirmModal, {
          message: t('gateway.ws.switch.confirm'),
          danger: true,
          onCancel: () => setPendingSwitch(null),
          onConfirm: () => {
            const target = pendingSwitch
            setPendingSwitch(null)
            switchTo(target)
          },
        })
      : null,
    confirmDelete
      ? h(ConfirmModal, {
          message: t('gateway.ws.delete.confirm'),
          danger: true,
          confirmLabel: t('gateway.action.restoreInherit'),
          onCancel: () => setConfirmDelete(false),
          onConfirm: deleteWorkspace,
        })
      : null,
  )
}

export const WorkspacesPage = memo(WorkspacesPageImpl)
