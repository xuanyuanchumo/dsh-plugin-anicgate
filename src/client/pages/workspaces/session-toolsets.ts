/**
 * v1.39：工作空间「会话与最小工具集」面板。
 * 会话列表来自 /workspaces/:idx/sessions；默认继承会话预设官方工具集，自定义为相对继承默认的 delta。
 * v1.40 起复用其详情加载/保存能力到会话栏独立抽屉（useSessionToolsetEditor）。
 */
import { h, memo, useE, useM, useR, useS, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { apiGet, apiWrite, errorText, isAborted, sessionPath, workspacePath } from '../../api.js'
import { Badge, Button } from '../../ui.js'
import type {
  SessionToolItem,
  SessionToolsetDetail,
  WorkspaceSessionList,
  WorkspaceSessionSummary,
} from '../../types.js'

export interface SessionToolsetEditor {
  detail: SessionToolsetDetail | null
  loading: boolean
  saving: boolean
  error: string | null
  mode: 'inherit' | 'custom'
  added: string[]
  removed: string[]
  dirty: boolean
  setMode: (mode: 'inherit' | 'custom') => void
  toggleTool: (row: SessionToolItem, nextChecked: boolean) => void
  save: () => void
  reload: () => void
  toolChecked: (row: SessionToolItem) => boolean
  toolDisabled: (row: SessionToolItem) => boolean
}

const SESSION_DETAIL_TTL_MS = 30_000
const inflightDetail = new Map<string, Promise<SessionToolsetDetail>>()

function loadSessionDetail(ref: string, force: boolean): Promise<SessionToolsetDetail> {
  if (!force) {
    const pending = inflightDetail.get(ref)
    if (pending) return pending
  }
  const req = apiGet<SessionToolsetDetail>(sessionPath(ref), {
    force,
    ttlMs: SESSION_DETAIL_TTL_MS,
  })
  if (!force) {
    inflightDetail.set(ref, req)
    const clear = (): void => {
      if (inflightDetail.get(ref) === req) inflightDetail.delete(ref)
    }
    req.then(clear, clear)
  }
  return req
}

/** 共享会话工具集编辑状态机（工作空间页与 v1.40 会话抽屉复用）。 */
export function useSessionToolsetEditor(
  ref: string | null,
  refreshKey: number,
  notify?: (kind: 'success' | 'error', text: string) => void,
): SessionToolsetEditor {
  const [detailRaw, setDetail] = useS<SessionToolsetDetail | null>(null)
  const [loadingRaw, setLoading] = useS(false)
  const [saving, setSaving] = useS(false)
  const [errorState, setErrorState] = useS<{ ref: string; code: string } | null>(null)
  const [mode, setModeS] = useS<'inherit' | 'custom'>('inherit')
  const [added, setAdded] = useS<string[]>([])
  const [removed, setRemoved] = useS<string[]>([])
  const [localKey, setLocalKey] = useS(0)
  const latestRef = useR<string | null>(ref)
  latestRef.current = ref
  // v1.43：所有派生状态按当前 ref 隔离，切换会话后旧详情/旧错误立即失效，防止跨会话误展示或误保存。
  const detail = detailRaw && ref && detailRaw.ref === ref ? detailRaw : null
  const error = errorState && ref && errorState.ref === ref ? errorState.code : null
  const loading = loadingRaw || (!!ref && !detail && !error)

  const resetDraft = (d: SessionToolsetDetail): void => {
    setModeS(d.override.mode)
    setAdded([...d.override.added])
    setRemoved([...d.override.removed])
  }

  useE(() => {
    if (!ref) {
      setDetail(null)
      setErrorState(null)
      return
    }
    const ctrl = new AbortController()
    setLoading(true)
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') setLocalKey((k) => k + 1)
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      document.addEventListener('visibilitychange', onVisible, { once: true })
    }
    loadSessionDetail(ref, localKey > 0)
      .then((d) => {
        if (ctrl.signal.aborted) return
        setDetail(d)
        resetDraft(d)
        setErrorState(null)
      })
      .catch((err) => {
        if (!ctrl.signal.aborted && !isAborted(err))
          setErrorState({ ref, code: errorText(err).code })
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false)
      })
    return () => {
      ctrl.abort()
      if (typeof document !== 'undefined')
        document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ref, refreshKey, localKey])

  const baseSet = useM(() => {
    const s = new Set<string>()
    if (!detail) return s
    for (const n of detail.inherited.baseTools) s.add(n)
    for (const n of detail.inherited.workspacePinned) s.add(n)
    return s
  }, [detail])

  const dirty = useM(() => {
    if (!detail) return false
    if (mode !== detail.override.mode) return true
    if (mode === 'inherit') return false
    const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
      if (a.length !== b.length) return false
      const sb = new Set(b)
      return a.every((x) => sb.has(x))
    }
    return !sameSet(added, detail.override.added) || !sameSet(removed, detail.override.removed)
  }, [detail, mode, added, removed])

  const toolChecked = (row: SessionToolItem): boolean => {
    if (mode === 'inherit') return row.included
    if (removed.includes(row.name)) return false
    if (added.includes(row.name)) return true
    return baseSet.has(row.name)
  }

  const toolDisabled = (row: SessionToolItem): boolean => {
    if (mode !== 'custom') return true
    if (row.internal) return true
    if (row.state === 'blocked' && !row.included) return true
    if (!row.included && !baseSet.has(row.name)) {
      return !row.available || !row.inSessionUniverse
    }
    return false
  }

  const toggleTool = (row: SessionToolItem, nextChecked: boolean): void => {
    if (mode !== 'custom' || toolDisabled(row)) return
    const isBase = baseSet.has(row.name)
    if (nextChecked) {
      setRemoved((r) => r.filter((x) => x !== row.name))
      if (!isBase) setAdded((a) => (a.includes(row.name) ? a : [...a, row.name]))
    } else {
      setAdded((a) => a.filter((x) => x !== row.name))
      if (isBase && !row.internal) setRemoved((r) => (r.includes(row.name) ? r : [...r, row.name]))
    }
  }

  const save = (): void => {
    if (!ref || !detail || saving || !dirty) return
    const saveRef = ref
    const revision = detail.revision
    setSaving(true)
    setErrorState(null)
    const body =
      mode === 'inherit'
        ? { mode: 'inherit' as const }
        : { mode: 'custom' as const, added: [...added].sort(), removed: [...removed].sort() }
    apiWrite<SessionToolsetDetail>('PUT', `${sessionPath(saveRef)}/toolset`, body, {
      ifMatch: revision,
    })
      .then((d) => {
        if (latestRef.current !== saveRef) return
        setDetail(d)
        resetDraft(d)
        notify?.('success', t('gateway.ws.sessions.saved', { revision: d.revision }))
      })
      .catch((err) => {
        if (latestRef.current !== saveRef) return
        const info = errorText(err)
        setErrorState({ ref: saveRef, code: info.code })
        notify?.('error', t('gateway.ws.sessions.saveError', { code: info.code }))
        if (info.code === 'GW-E-613') setLocalKey((k) => k + 1)
      })
      .finally(() => setSaving(false))
  }

  const setMode = (next: 'inherit' | 'custom'): void => {
    if (next === 'inherit') {
      setModeS('inherit')
      setAdded([])
      setRemoved([])
    } else {
      setModeS('custom')
    }
  }

  return {
    detail,
    loading,
    saving,
    error,
    mode,
    added,
    removed,
    dirty,
    setMode,
    toggleTool,
    save,
    reload: () => setLocalKey((k) => k + 1),
    toolChecked,
    toolDisabled,
  }
}

function runtimeBadge(s: WorkspaceSessionSummary): string {
  return t(`gateway.ws.sessions.runtime.${s.runtimeState}`)
}

export function SessionToolsetEditorView(props: {
  editor: SessionToolsetEditor
  headerExtra?: unknown
}): ReactElement {
  const { editor } = props
  const d = editor.detail
  if (editor.error && !d) {
    return h(
      'div',
      { className: 'tg-banner', role: 'alert' },
      t('gateway.ws.sessions.loadError', { code: editor.error }),
    )
  }
  if (!d) {
    return h(
      'div',
      { className: 'tg-muted' },
      t(editor.loading ? 'gateway.ws.sessions.loading' : 'gateway.ws.sessions.empty'),
    )
  }
  const conflicts = d.effective.conflicts
  return h(
    'div',
    { 'data-session-ref': d.ref, 'data-session-toolset': 'true' },
    h(
      'div',
      { className: 'tg-ws-toolbar' },
      props.headerExtra ?? null,
      h('span', { className: 'tg-muted' }, t('gateway.ws.sessions.mode')),
      h(
        'select',
        {
          className: 'tg-select',
          'aria-label': t('gateway.ws.sessions.mode'),
          value: editor.mode,
          disabled: editor.saving,
          onChange: (ev: { target: { value: string } }) =>
            editor.setMode(ev.target.value === 'custom' ? 'custom' : 'inherit'),
        },
        h('option', { value: 'inherit' }, t('gateway.ws.sessions.mode.inherit')),
        h('option', { value: 'custom' }, t('gateway.ws.sessions.mode.custom')),
      ),
      h('span', { className: 'tg-muted' }, `r${d.revision}`),
      editor.dirty
        ? h(
            Button,
            { variant: 'primary', disabled: editor.saving, onClick: editor.save },
            t('gateway.ws.sessions.save'),
          )
        : null,
      editor.dirty
        ? h(
            Button,
            { variant: 'ghost', disabled: editor.saving, onClick: editor.reload },
            t('gateway.ws.sessions.discard'),
          )
        : h(
            Button,
            { variant: 'ghost', disabled: editor.loading, onClick: editor.reload },
            t('gateway.ws.sessions.refresh'),
          ),
    ),
    h(
      'div',
      { className: 'tg-muted', style: { margin: '6px 0' } },
      editor.mode === 'inherit'
        ? t('gateway.ws.sessions.inheritNote')
        : t('gateway.ws.sessions.customNote'),
    ),
    editor.error
      ? h(
          'div',
          { className: 'tg-error', role: 'alert' },
          t('gateway.ws.sessions.saveError', { code: editor.error }),
        )
      : null,
    conflicts.length > 0
      ? h(
          'div',
          { className: 'tg-banner', role: 'status' },
          h('strong', null, `${t('gateway.ws.sessions.conflicts')}: `),
          conflicts.map((c) => `${c.tool} (${c.code})`).join('；'),
        )
      : null,
    h(
      'div',
      { className: 'tg-muted', style: { marginBottom: '6px' } },
      `${t('gateway.ws.sessions.summary')}: ${t('gateway.ws.sessions.summaryCounts', {
        inherited: d.inherited.baseTools.length,
        added: editor.mode === 'custom' ? editor.added.length : 0,
        removed: editor.mode === 'custom' ? editor.removed.length : 0,
      })}`,
    ),
    h(
      'div',
      { className: 'tg-list', role: 'list', 'aria-label': t('gateway.ws.sessions.tools') },
      d.tools.map((row) =>
        h(
          'label',
          {
            key: row.name,
            role: 'listitem',
            className: 'tg-check-row',
            title: row.reasonCode ?? row.state,
            style: {
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              padding: '4px 0',
              flexWrap: 'wrap',
            },
          },
          h('input', {
            type: 'checkbox',
            checked: editor.toolChecked(row),
            disabled: editor.toolDisabled(row),
            onChange: (ev: { target: { checked: boolean } }) =>
              editor.toggleTool(row, ev.target.checked),
          }),
          h('code', null, row.name),
          h(Badge, null, row.state),
          row.internal ? h(Badge, null, t('gateway.ws.sessions.internal')) : null,
          !row.available ? h(Badge, null, t('gateway.ws.sessions.unavailable')) : null,
        ),
      ),
    ),
  )
}

function SessionToolsetsPanelImpl(props: {
  workspaceIndex: string
  refreshKey: number
  notify: (kind: 'success' | 'error', text: string) => void
}): ReactElement {
  const [list, setList] = useS<WorkspaceSessionList | null>(null)
  const [selected, setSelected] = useS('')
  const [listErr, setListErr] = useS<string | null>(null)
  const localKey = 0

  useE(() => {
    if (!props.workspaceIndex) {
      setList(null)
      return
    }
    const ctrl = new AbortController()
    apiGet<WorkspaceSessionList>(
      `${workspacePath(props.workspaceIndex)}/sessions?offset=0&limit=50`,
      {
        signal: ctrl.signal,
      },
    )
      .then((data) => {
        setList(data)
        setListErr(null)
        setSelected((prev) =>
          data.sessions.some((s) => s.ref === prev) ? prev : (data.sessions[0]?.ref ?? ''),
        )
      })
      .catch((err) => {
        if (!isAborted(err)) setListErr(errorText(err).code)
      })
    return () => ctrl.abort()
  }, [props.workspaceIndex, props.refreshKey, localKey])

  const editor = useSessionToolsetEditor(
    selected || null,
    props.refreshKey + localKey,
    props.notify,
  )
  if (!props.workspaceIndex) return h('span', { hidden: true })
  if (listErr) {
    return h(
      'div',
      { className: 'tg-banner', role: 'alert' },
      t('gateway.ws.sessions.listError', { code: listErr }),
    )
  }
  if (!list) return h('div', { className: 'tg-muted' }, t('gateway.ws.sessions.loading'))
  if (list.total === 0) {
    return h('div', { className: 'tg-muted' }, t('gateway.ws.sessions.empty'))
  }
  return h(
    'section',
    { className: 'tg-card', 'aria-label': t('gateway.ws.sessions.title') },
    h('h3', { className: 'tg-card-title' }, t('gateway.ws.sessions.title')),
    h(
      'div',
      { className: 'tg-list', role: 'listbox', 'aria-label': t('gateway.ws.sessions.title') },
      list.sessions.map((s: WorkspaceSessionSummary) =>
        h(
          'button',
          {
            key: s.ref,
            type: 'button',
            role: 'option',
            'aria-selected': s.ref === selected,
            className: s.ref === selected ? 'tg-btn tg-btn--primary' : 'tg-btn',
            onClick: () => setSelected(s.ref),
            style: { margin: '2px 4px 2px 0' },
          },
          s.runtimeIndex ? `${s.runtimeIndex} · ` : '',
          s.presetId ?? t('gateway.ws.sessions.presetUnknown'),
          ' · ',
          runtimeBadge(s),
          ` · ${s.toolset.effectiveCount}`,
          s.toolset.mode === 'custom' ? ` · ${t('gateway.ws.sessions.mode.custom')}` : '',
        ),
      ),
    ),
    selected ? h(SessionToolsetEditorView, { editor }) : null,
  )
}

export const SessionToolsetsPanel = memo(SessionToolsetsPanelImpl)
