/** v1.36：工作空间页动作工厂（从 pages/Workspaces.ts 拆分）：校验、保存/冲突/删除/建议、三态矩阵与 scope 变更，纯闭包操作注入的状态与 API。 */
import { t } from '../../i18n/dict.js'
import { reasonLabel } from '../../i18n/reasons.js'
import { apiGet, apiWrite, errorText, workspacePath } from '../../api.js'
import type { ToastMessage } from '../../ui.js'
import type { WorkspaceDetail, WorkspaceDetailTool, WorkspaceSummary } from '../../types.js'
import { SCOPE_MAX_PLUGINS, SCOPE_MAX_TAGS, SCOPE_MAX_TOOLS } from '../../../shared/limits.js'
import {
  cloneDraft,
  draftFromDetail,
  groupStateOf,
  patchFromDraft,
  stateOf,
  type Draft,
  type Limits,
} from './model.js'

export interface WorkspaceGroup {
  plugin: string
  tools: WorkspaceDetailTool[]
}

type Notify = (kind: ToastMessage['kind'], text: string) => void
type SetState<T> = (value: T | ((prev: T) => T)) => void
type Ref<T> = { current: T }

export interface WorkspaceActionsContext {
  notify: Notify
  limits: Limits
  selected: string
  dirty: boolean
  draft: Draft | null
  detail: WorkspaceDetail | null
  baselineRev: number
  conflict: { latest: WorkspaceDetail | null; showDiff: boolean } | null
  grouped: WorkspaceGroup[]
  selectedRef: Ref<string>
  savingRef: Ref<boolean>
  busySugRef: Ref<boolean>
  detailSigRef: Ref<string>
  setSelected: SetState<string>
  setDetail: SetState<WorkspaceDetail | null>
  setDetailErr: SetState<string | null>
  setBaseline: SetState<Draft | null>
  setBaselineRev: SetState<number>
  setDraft: SetState<Draft | null>
  setConflict: SetState<{ latest: WorkspaceDetail | null; showDiff: boolean } | null>
  setSaving: SetState<boolean>
  setBusySug: SetState<string | null>
  setLocalKey: SetState<number>
  setPendingSwitch: SetState<string | null>
  setConfirmDelete: SetState<boolean>
  setFocusIdx: SetState<number>
  setScrollTop: SetState<number>
  setFollowFocus: SetState<boolean>
}

export function createWorkspaceActions(ctx: WorkspaceActionsContext) {
  const {
    notify,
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
  } = ctx
  const applyDetail = (d: WorkspaceDetail): void => {
    detailSigRef.current = JSON.stringify(d)
    setDetail(d)
    setDetailErr(null)
    const base = draftFromDetail(d)
    setBaseline(base)
    setBaselineRev(d.revision)
    setDraft(d.configured ? cloneDraft(base) : null)
    setConflict(null)
    setFocusIdx(0)
    setScrollTop(0)
    setFollowFocus(true)
  }

  const validateDraft = (d: Draft): boolean => {
    // inherit 模式忽略 pinned / denied / scope，只保存模式
    if (d.mode !== 'custom') return true
    const s = d.scope
    if (s.restrict && s.allowPlugins.length + s.allowTools.length + s.allowTags.length === 0) {
      notify('error', t('gateway.ws.scope.invalid'))
      return false
    }
    if (d.pinned.length > limits.maxPinned) {
      notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
      return false
    }
    if (d.denied.length > limits.maxDenied) {
      notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
      return false
    }
    if (d.pinned.some((n) => d.denied.includes(n))) {
      notify('error', reasonLabel('WORKSPACE_PINNED_DENIED'))
      return false
    }
    return true
  }

  const save = (): void => {
    if (!draft || !detail || savingRef.current || conflict !== null) return
    if (!validateDraft(draft)) return
    savingRef.current = true
    setSaving(true)
    const idx = detail.index
    const body = patchFromDraft(draft)
    apiWrite<WorkspaceDetail>('PUT', workspacePath(idx), body, { ifMatch: baselineRev })
      .then((d) => {
        if (selectedRef.current === idx) applyDetail(d)
        notify('success', t('gateway.ws.save.done'))
        setLocalKey((k) => k + 1)
      })
      .catch((err) => {
        const { code } = errorText(err)
        if (code === 'GW-E-609') {
          apiGet<WorkspaceDetail>(workspacePath(idx), { force: true })
            .then((latest) => setConflict({ latest, showDiff: false }))
            .catch(() => setConflict({ latest: null, showDiff: false }))
          return
        }
        notify('error', `${t('gateway.ws.save.failed', { code })} · ${reasonLabel(code)}`)
      })
      .finally(() => {
        savingRef.current = false
        setSaving(false)
      })
  }

  const switchTo = (idx: string): void => {
    setConflict(null)
    setDetail(null)
    setDraft(null)
    setBaseline(null)
    setFocusIdx(0)
    setScrollTop(0)
    setFollowFocus(true)
    setSelected(idx)
  }

  const requestSwitch = (idx: string): void => {
    if (savingRef.current || idx === selected) return
    if (dirty) setPendingSwitch(idx)
    else switchTo(idx)
  }

  const startConfigure = (): void => {
    if (!detail) return
    const base = draftFromDetail(detail)
    setBaseline(base)
    setBaselineRev(detail.revision)
    setDraft({ ...cloneDraft(base), mode: 'custom' })
  }

  const deleteWorkspace = (): void => {
    if (!detail || savingRef.current) return
    setConfirmDelete(false)
    savingRef.current = true
    setSaving(true)
    const idx = detail.index
    apiWrite<WorkspaceSummary>('DELETE', workspacePath(idx), undefined, { ifMatch: baselineRev })
      .then(() => {
        notify('success', t('gateway.ws.delete.done'))
        setDraft(null)
        setBaseline(null)
        setConflict(null)
        apiGet<WorkspaceDetail>(workspacePath(idx), { force: true })
          .then((d) => applyDetail(d))
          .catch(() => undefined)
        setLocalKey((k) => k + 1)
      })
      .catch((err) => notify('error', reasonLabel(errorText(err).code)))
      .finally(() => {
        savingRef.current = false
        setSaving(false)
      })
  }

  const loadLatest = (): void => {
    if (!detail) return
    const idx = detail.index
    const apply = (d: WorkspaceDetail): void => {
      applyDetail(d)
      if (!d.configured) setLocalKey((k) => k + 1)
    }
    if (conflict?.latest) apply(conflict.latest)
    else
      apiGet<WorkspaceDetail>(workspacePath(idx), { force: true })
        .then(apply)
        .catch((err) => notify('error', reasonLabel(errorText(err).code)))
  }

  const actSuggestion = (tool: string, action: 'accept' | 'dismiss'): void => {
    if (!detail || dirty || savingRef.current || busySugRef.current) return
    busySugRef.current = true
    setBusySug(`${action}:${tool}`)
    apiWrite<WorkspaceDetail>(
      'POST',
      `${workspacePath(detail.index)}/suggestions`,
      { tool, action },
      { ifMatch: baselineRev },
    )
      .then((d) => {
        applyDetail(d)
        notify(
          'success',
          action === 'accept'
            ? t('gateway.ws.suggestion.accepted')
            : t('gateway.ws.suggestion.dismissed'),
        )
        setLocalKey((k) => k + 1)
      })
      .catch((err) => notify('error', reasonLabel(errorText(err).code)))
      .finally(() => {
        busySugRef.current = false
        setBusySug(null)
      })
  }

  const setToolState = (name: string, target: 'eligible' | 'pinned' | 'denied'): void => {
    setDraft((prev) => {
      if (!prev || stateOf(name, prev) === target) return prev
      let pinned = prev.pinned.filter((n) => n !== name)
      let denied = prev.denied.filter((n) => n !== name)
      if (target === 'pinned') {
        if (pinned.length >= limits.maxPinned) {
          notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
          return prev
        }
        pinned = [...pinned, name]
      } else if (target === 'denied') {
        if (denied.length >= limits.maxDenied) {
          notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
          return prev
        }
        denied = [...denied, name]
      }
      return { ...prev, pinned, denied }
    })
  }

  const cycleTool = (name: string, dir: 1 | -1): void => {
    const d = draft
    if (!d) return
    const order = ['eligible', 'pinned', 'denied'] as const
    const cur = order.indexOf(stateOf(name, d))
    const next = order[(cur + dir + order.length) % order.length] as
      | 'eligible'
      | 'pinned'
      | 'denied'
    setToolState(name, next)
  }

  const cycleGroup = (plugin: string): void => {
    const groupTools = grouped.find((g) => g.plugin === plugin)?.tools ?? []
    const names = groupTools.map((x) => x.name)
    setDraft((prev) => {
      if (!prev || names.length === 0) return prev
      const cur = groupStateOf(groupTools, prev)
      const target: 'eligible' | 'pinned' | 'denied' =
        cur === 'eligible' ? 'pinned' : cur === 'pinned' ? 'denied' : 'eligible'
      let pinned = prev.pinned.filter((n) => !names.includes(n))
      let denied = prev.denied.filter((n) => !names.includes(n))
      if (target === 'pinned') {
        if (pinned.length + names.length > limits.maxPinned) {
          notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
          return prev
        }
        pinned = [...pinned, ...names]
      } else if (target === 'denied') {
        if (denied.length + names.length > limits.maxDenied) {
          notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
          return prev
        }
        denied = [...denied, ...names]
      }
      return { ...prev, pinned, denied }
    })
  }

  const SCOPE_CAPS: Record<'allowPlugins' | 'allowTools' | 'allowTags', number> = {
    allowPlugins: SCOPE_MAX_PLUGINS,
    allowTools: SCOPE_MAX_TOOLS,
    allowTags: SCOPE_MAX_TAGS,
  }
  const SCOPE_KINDS: Record<'allowPlugins' | 'allowTools' | 'allowTags', string> = {
    allowPlugins: 'plugins',
    allowTools: 'tools',
    allowTags: 'tags',
  }
  const toggleScope = (field: 'allowPlugins' | 'allowTools' | 'allowTags', value: string): void => {
    setDraft((prev) => {
      if (!prev) return prev
      const cur = prev.scope[field]
      if (!cur.includes(value)) {
        const cap = SCOPE_CAPS[field]
        if (cur.length >= cap) {
          notify(
            'error',
            t('gateway.ws.scope.limit', {
              kind: t(`gateway.ws.scope.kind.${SCOPE_KINDS[field]}`),
              max: cap,
            }),
          )
          return prev
        }
      }
      const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value]
      return { ...prev, scope: { ...prev.scope, [field]: next } }
    })
  }
  return {
    applyDetail,
    validateDraft,
    save,
    switchTo,
    requestSwitch,
    startConfigure,
    deleteWorkspace,
    loadLatest,
    actSuggestion,
    setToolState,
    cycleTool,
    cycleGroup,
    toggleScope,
  }
}
