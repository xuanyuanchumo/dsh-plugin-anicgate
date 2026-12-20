/**
 * 工作空间页（v1.3/v1.4）：选择器、继承/自定义、按插件分组三态矩阵（虚拟滚动 + 全键盘）、
 * scope 折叠区、自动拉取建议、本地同构预览（v1.9：150ms 去抖服务端预览 + 本地回退）、粘性保存栏、409/611 处理、草稿期间暂停轮询。
 */
import { h, useE, useM, useR, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { reasonLabel } from '../i18n/reasons.js'
import {
  API,
  apiGet,
  apiPreviewWorkspace,
  apiWrite,
  errorText,
  isAborted,
  workspacePath,
} from '../api.js'
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  Empty,
  ErrorBox,
  Skeleton,
  type ToastMessage,
} from '../ui.js'
import type {
  AutoPullMode,
  ConfigEnvelope,
  GatewayStatus,
  WorkspaceDetail,
  WorkspaceDetailTool,
  WorkspaceMode,
  WorkspacePreview,
  WorkspaceScope,
  WorkspaceSummary,
} from '../types.js'

interface Draft {
  mode: WorkspaceMode
  scope: WorkspaceScope
  pinned: string[]
  denied: string[]
  autoPullMode: AutoPullMode
}

interface Limits {
  maxPinned: number
  maxDenied: number
  maxActiveTools: number
  maxActiveTokens: number
  applyMode: 'next-session' | 'immediate'
}

const DEFAULT_LIMITS: Limits = {
  maxPinned: 32,
  maxDenied: 256,
  maxActiveTools: 60,
  maxActiveTokens: 12000,
  applyMode: 'next-session',
}
const ROW_H = 36
const VIEWPORT_H = 480

function emptyScope(): WorkspaceScope {
  return { restrict: false, allowPlugins: [], allowTools: [], allowTags: [] }
}

function cloneDraft(d: Draft): Draft {
  return {
    mode: d.mode,
    scope: {
      restrict: d.scope.restrict,
      allowPlugins: [...d.scope.allowPlugins],
      allowTools: [...d.scope.allowTools],
      allowTags: [...d.scope.allowTags],
    },
    pinned: [...d.pinned],
    denied: [...d.denied],
    autoPullMode: d.autoPullMode,
  }
}

function draftFromDetail(d: WorkspaceDetail): Draft {
  const scope = d.scope
    ? {
        restrict: d.scope.restrict === true,
        allowPlugins: [...(d.scope.allowPlugins ?? [])],
        allowTools: [...(d.scope.allowTools ?? [])],
        allowTags: [...(d.scope.allowTags ?? [])],
      }
    : emptyScope()
  return {
    mode: d.mode,
    scope,
    pinned: d.tools.filter((x) => x.state === 'pinned').map((x) => x.name),
    denied: d.tools.filter((x) => x.state === 'denied').map((x) => x.name),
    autoPullMode: d.autoPull.mode,
  }
}

function symDiff(a: string[], b: string[]): string[] {
  const setA = new Set(a)
  const setB = new Set(b)
  const out: string[] = []
  for (const x of setA) if (!setB.has(x)) out.push(x)
  for (const x of setB) if (!setA.has(x)) out.push(x)
  return out
}

function countChanges(base: Draft | null, draft: Draft | null): number {
  if (!base || !draft) return 0
  let n = 0
  if (base.mode !== draft.mode) n += 1
  if (base.autoPullMode !== draft.autoPullMode) n += 1
  if (JSON.stringify(base.scope) !== JSON.stringify(draft.scope)) n += 1
  n += symDiff(base.pinned, draft.pinned).length + symDiff(base.denied, draft.denied).length
  return n
}

function normalizeScope(s: WorkspaceScope): WorkspaceScope {
  const uniq = (arr: string[]): string[] => Array.from(new Set(arr)).sort()
  return {
    restrict: s.restrict,
    allowPlugins: uniq(s.allowPlugins),
    allowTools: uniq(s.allowTools),
    allowTags: uniq(s.allowTags),
  }
}

function patchFromDraft(d: Draft): {
  mode: WorkspaceMode
  scope: WorkspaceScope
  pinned: string[]
  denied: string[]
  autoPull: { mode: AutoPullMode }
} {
  return {
    mode: d.mode,
    scope: normalizeScope(d.scope),
    pinned: d.pinned.filter((n) => !d.denied.includes(n)),
    denied: d.denied.filter((n) => !d.pinned.includes(n)),
    autoPull: { mode: d.autoPullMode },
  }
}

function inDraftScope(tool: WorkspaceDetailTool, scope: WorkspaceScope): boolean {
  if (!scope.restrict) return true
  if (scope.allowTools.includes(tool.name)) return true
  if (tool.pluginId !== null && scope.allowPlugins.includes(tool.pluginId)) return true
  return tool.tags.some((tag) => scope.allowTags.includes(tag))
}

/** 与网关 workspace/view.ts 的 projectPreview 同构的本地预览（纯函数，不落盘）。 */
function computePreview(detail: WorkspaceDetail, draft: Draft, limits: Limits): WorkspacePreview {
  const tools = detail.tools
  const byName = new Map(tools.map((x) => [x.name, x]))
  // 与网关相反：mode=inherit 时忽略 pinned/denied/scope/autoPull 编辑内容（后端 compose 同样处理）
  const inherit = draft.mode !== 'custom'
  const effScope = inherit ? emptyScope() : draft.scope
  const denied = new Set(inherit ? [] : draft.denied)
  const conflicts: WorkspacePreview['conflicts'] = []
  const pinnedEff: string[] = []
  if (!inherit)
    for (const name of draft.pinned) {
      const tool = byName.get(name)
      if (!tool) {
        conflicts.push({ tool: name, code: 'TOOL_NOT_IN_POOL' })
        continue
      }
      if (denied.has(name)) {
        conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_DENIED' })
        continue
      }
      if (!inDraftScope(tool, effScope)) {
        conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_OUT_OF_SCOPE' })
        continue
      }
      if (!tool.available) {
        conflicts.push({ tool: name, code: 'WORKSPACE_PINNED_UNAVAILABLE' })
        continue
      }
      if (!pinnedEff.includes(name)) pinnedEff.push(name)
    }
  const seen = new Set(pinnedEff)
  const seed = [...pinnedEff]
  let baseCount = 0
  for (const tool of tools) {
    if (tool.baseCandidate !== true || !tool.available) continue
    if (!inDraftScope(tool, effScope)) continue
    if (seen.has(tool.name)) continue
    seed.push(tool.name)
    seen.add(tool.name)
    baseCount += 1
  }
  const seedTokens = seed.reduce((sum, name) => sum + (byName.get(name)?.tokens ?? 0), 0)
  const allTokens = tools.reduce((sum, tool) => sum + (tool.tokens ?? 0), 0)
  if (seed.length > limits.maxActiveTools || seedTokens > limits.maxActiveTokens) {
    conflicts.push({ tool: '*', code: 'WORKSPACE_PINNED_OVER_BUDGET' })
  }
  const allowedCount = tools.filter((tool) => tool.available && inDraftScope(tool, effScope)).length
  const eligibleCount = Math.max(0, allowedCount - pinnedEff.length - baseCount)
  let unmatched = { plugins: [] as string[], tools: [] as string[], tags: [] as string[] }
  if (!inherit && draft.scope.restrict) {
    const pluginIds = new Set<string>()
    const tags = new Set<string>()
    for (const tool of tools) {
      if (tool.pluginId) pluginIds.add(tool.pluginId)
      for (const tag of tool.tags) tags.add(tag)
    }
    unmatched = {
      plugins: draft.scope.allowPlugins.filter((p) => !pluginIds.has(p)),
      tools: draft.scope.allowTools.filter((n) => !byName.has(n)),
      tags: draft.scope.allowTags.filter((tag) => !tags.has(tag)),
    }
  }
  return {
    pinnedCount: pinnedEff.length,
    deniedCount: inherit
      ? 0
      : tools.filter((tool) => denied.has(tool.name) && tool.available).length,
    eligibleCount,
    seedCount: seed.length,
    seedTokens,
    allTokens,
    savedRatio: allTokens > 0 ? Math.round((1 - seedTokens / allTokens) * 1000) / 1000 : 0,
    conflicts,
    unmatched,
  }
}

type Uniform = 'eligible' | 'pinned' | 'denied' | 'mixed'

function groupStateOf(tools: WorkspaceDetailTool[], draft: Draft): Uniform {
  if (tools.length === 0) return 'eligible'
  let pinned = 0
  let denied = 0
  for (const tool of tools) {
    if (draft.denied.includes(tool.name)) denied += 1
    else if (draft.pinned.includes(tool.name)) pinned += 1
  }
  if (pinned === tools.length) return 'pinned'
  if (denied === tools.length) return 'denied'
  if (pinned === 0 && denied === 0) return 'eligible'
  return 'mixed'
}

function stateOf(name: string, draft: Draft): 'eligible' | 'pinned' | 'denied' {
  if (draft.denied.includes(name)) return 'denied'
  if (draft.pinned.includes(name)) return 'pinned'
  return 'eligible'
}

interface VRow {
  kind: 'group' | 'tool'
  plugin: string
  groupSize: number
  tool?: WorkspaceDetailTool
}

function draftDiff(
  base: Draft,
  draft: Draft,
): Array<{ field: string; before: string; after: string }> {
  const out: Array<{ field: string; before: string; after: string }> = []
  const push = (field: string, a: unknown, b: unknown): void => {
    const sa = JSON.stringify(a)
    const sb = JSON.stringify(b)
    if (sa !== sb) out.push({ field, before: sa, after: sb })
  }
  push('mode', base.mode, draft.mode)
  push('scope', base.scope, draft.scope)
  push('pinned', base.pinned, draft.pinned)
  push('denied', base.denied, draft.denied)
  push('autoPull.mode', base.autoPullMode, draft.autoPullMode)
  return out
}

export function WorkspacesPage(props: {
  refreshKey: number
  status: GatewayStatus
  notify: (kind: ToastMessage['kind'], text: string) => void
}): ReactElement {
  const [list, setList] = useS<WorkspaceSummary[] | null>(null)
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
  const [serverPreview, setServerPreview] = useS<{ key: string; data: WorkspacePreview } | null>(
    null,
  )
  const listRef = useR<HTMLDivElement | null>(null)
  const loadedRef = useR(false)

  const dirty = useM(
    () => draft !== null && baseline !== null && JSON.stringify(draft) !== JSON.stringify(baseline),
    [draft, baseline],
  )
  const dirtyRef = useR(dirty)
  dirtyRef.current = dirty
  const selectedRef = useR(selected)
  selectedRef.current = selected
  const changes = useM(() => countChanges(baseline, draft), [baseline, draft])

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
          maxPinned: Math.min(
            n(w.maxPinnedTools, DEFAULT_LIMITS.maxPinned),
            DEFAULT_LIMITS.maxPinned,
          ),
          maxDenied: Math.min(
            n(w.maxDeniedTools, DEFAULT_LIMITS.maxDenied),
            DEFAULT_LIMITS.maxDenied,
          ),
          maxActiveTools: n(c.maxActiveTools, DEFAULT_LIMITS.maxActiveTools),
          maxActiveTokens: n(c.maxActiveTokens, DEFAULT_LIMITS.maxActiveTokens),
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
    apiGet<{ workspaces: WorkspaceSummary[] }>(API.workspaces, { signal: ctrl.signal })
      .then((res) => {
        loadedRef.current = true
        setList(res.workspaces)
        setListErr(null)
        setSelected((prev) => {
          if (prev !== '' && res.workspaces.some((w) => w.index === prev)) return prev
          const cur = props.status.session?.workspace?.index ?? ''
          if (cur !== '' && res.workspaces.some((w) => w.index === cur)) return cur
          return res.workspaces[0]?.index ?? ''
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
    if ((dirtyRef.current || conflict !== null) && draft !== null) return
    const ctrl = new AbortController()
    setDetailLoading(true)
    apiGet<WorkspaceDetail>(workspacePath(selected), { signal: ctrl.signal })
      .then((d) => {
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
      .finally(() => setDetailLoading(false))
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

  const applyDetail = (d: WorkspaceDetail): void => {
    setDetail(d)
    setDetailErr(null)
    const base = draftFromDetail(d)
    setBaseline(base)
    setBaselineRev(d.revision)
    setDraft(d.configured ? cloneDraft(base) : null)
    setConflict(null)
    setFocusIdx(0)
  }

  const validateDraft = (d: Draft): boolean => {
    // inherit 模式忽略 pinned / denied / scope，只保存模式
    if (d.mode !== 'custom') return true
    const s = d.scope
    if (s.restrict && s.allowPlugins.length + s.allowTools.length + s.allowTags.length === 0) {
      props.notify('error', t('gateway.ws.scope.invalid'))
      return false
    }
    if (d.pinned.length > limits.maxPinned) {
      props.notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
      return false
    }
    if (d.denied.length > limits.maxDenied) {
      props.notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
      return false
    }
    if (d.pinned.some((n) => d.denied.includes(n))) {
      props.notify('error', reasonLabel('WORKSPACE_PINNED_DENIED'))
      return false
    }
    return true
  }

  const save = (): void => {
    if (!draft || !detail || saving || conflict !== null) return
    if (!validateDraft(draft)) return
    setSaving(true)
    const idx = detail.index
    const body = patchFromDraft(draft)
    apiWrite<WorkspaceDetail>('PUT', workspacePath(idx), body, { ifMatch: baselineRev })
      .then((d) => {
        if (selectedRef.current === idx) applyDetail(d)
        props.notify('success', t('gateway.ws.save.done'))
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
        props.notify('error', `${t('gateway.ws.save.failed', { code })} · ${reasonLabel(code)}`)
      })
      .finally(() => setSaving(false))
  }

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

  const switchTo = (idx: string): void => {
    setConflict(null)
    setDetail(null)
    setDraft(null)
    setBaseline(null)
    setSelected(idx)
  }

  const requestSwitch = (idx: string): void => {
    if (saving || idx === selected) return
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
    if (!detail || saving) return
    setConfirmDelete(false)
    const idx = detail.index
    apiWrite<WorkspaceSummary>('DELETE', workspacePath(idx), undefined, { ifMatch: baselineRev })
      .then(() => {
        props.notify('success', t('gateway.ws.delete.done'))
        setDraft(null)
        setBaseline(null)
        setConflict(null)
        apiGet<WorkspaceDetail>(workspacePath(idx), { force: true })
          .then((d) => applyDetail(d))
          .catch(() => undefined)
        setLocalKey((k) => k + 1)
      })
      .catch((err) => props.notify('error', reasonLabel(errorText(err).code)))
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
        .catch((err) => props.notify('error', reasonLabel(errorText(err).code)))
  }

  const actSuggestion = (tool: string, action: 'accept' | 'dismiss'): void => {
    if (!detail || dirty) return
    setBusySug(`${action}:${tool}`)
    apiWrite<WorkspaceDetail>(
      'POST',
      `${workspacePath(detail.index)}/suggestions`,
      { tool, action },
      { ifMatch: baselineRev },
    )
      .then((d) => {
        applyDetail(d)
        props.notify(
          'success',
          action === 'accept'
            ? t('gateway.ws.suggestion.accepted')
            : t('gateway.ws.suggestion.dismissed'),
        )
        setLocalKey((k) => k + 1)
      })
      .catch((err) => props.notify('error', reasonLabel(errorText(err).code)))
      .finally(() => setBusySug(null))
  }

  const setToolState = (name: string, target: 'eligible' | 'pinned' | 'denied'): void => {
    setDraft((prev) => {
      if (!prev || stateOf(name, prev) === target) return prev
      let pinned = prev.pinned.filter((n) => n !== name)
      let denied = prev.denied.filter((n) => n !== name)
      if (target === 'pinned') {
        if (pinned.length >= limits.maxPinned) {
          props.notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
          return prev
        }
        pinned = [...pinned, name]
      } else if (target === 'denied') {
        if (denied.length >= limits.maxDenied) {
          props.notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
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

  const tools = detail?.tools ?? []
  const grouped = useM(() => {
    const map = new Map<string, WorkspaceDetailTool[]>()
    for (const tool of tools) {
      const key = tool.pluginId ?? ''
      const arr = map.get(key)
      if (arr) arr.push(tool)
      else map.set(key, [tool])
    }
    return Array.from(map.entries())
      .sort((a, b) => (a[0] === '' ? '\uffff' : a[0]).localeCompare(b[0] === '' ? '\uffff' : b[0]))
      .map(([plugin, items]) => ({
        plugin,
        tools: items.sort((a, b) => a.name.localeCompare(b.name)),
      }))
  }, [tools])

  const pluginIds = useM(() => {
    const set = new Set<string>()
    for (const tool of tools) if (tool.pluginId) set.add(tool.pluginId)
    return Array.from(set).sort()
  }, [tools])
  const allTags = useM(() => Array.from(new Set(tools.flatMap((x) => x.tags))).sort(), [tools])
  const allToolNames = useM(() => tools.map((x) => x.name).sort(), [tools])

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
          props.notify('error', t('gateway.ws.pinnedLimit', { max: limits.maxPinned }))
          return prev
        }
        pinned = [...pinned, ...names]
      } else if (target === 'denied') {
        if (denied.length + names.length > limits.maxDenied) {
          props.notify('error', t('gateway.ws.deniedLimit', { max: limits.maxDenied }))
          return prev
        }
        denied = [...denied, ...names]
      }
      return { ...prev, pinned, denied }
    })
  }

  const toggleScope = (field: 'allowPlugins' | 'allowTools' | 'allowTags', value: string): void => {
    setDraft((prev) => {
      if (!prev) return prev
      const cur = prev.scope[field]
      const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value]
      return { ...prev, scope: { ...prev.scope, [field]: next } }
    })
  }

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

  // 虚拟窗口（focusIdx 始终包含在渲染窗口内）
  const visibleCount = Math.ceil(VIEWPORT_H / ROW_H) + 10
  const baseStart = Math.max(0, Math.floor(scrollTop / ROW_H) - 5)
  const start = Math.max(
    0,
    Math.min(baseStart, focusIdx - 3, Math.max(0, rows.length - visibleCount)),
  )
  const end = Math.min(rows.length, start + visibleCount)

  useE(() => {
    const el = listRef.current?.querySelector(
      `[data-row-index="${focusIdx}"]`,
    ) as HTMLElement | null
    if (el && typeof el.focus === 'function') el.focus()
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  }, [focusIdx])

  const onListKeyDown = (ev: {
    key: string
    shiftKey: boolean
    preventDefault: () => void
  }): void => {
    if (rows.length === 0 || draft === null) return
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      setFocusIdx((i) => Math.min(rows.length - 1, i + 1))
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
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

  const listArea =
    list === null && listErr === null
      ? h(Skeleton, { cards: 2 })
      : listErr
        ? h(ErrorBox, { code: listErr, onRetry: () => setLocalKey((k) => k + 1) })
        : (list ?? []).length === 0
          ? h(Empty, { text: t('gateway.ws.none') })
          : h(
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
                    title: w.pathTail,
                    onClick: () => requestSwitch(w.index),
                  },
                  h('span', null, `${w.index} · ${w.pathTail || '—'}`),
                  h(
                    Badge,
                    { kind: w.configured ? 'success' : 'muted' },
                    w.configured ? t('gateway.ws.configured') : t('gateway.ws.unconfigured'),
                  ),
                  currentSessionWs === w.index
                    ? h(Badge, { kind: 'info' }, t('gateway.ws.current'))
                    : null,
                  w.pendingSuggestions > 0
                    ? h(Badge, { kind: 'info' }, `+${w.pendingSuggestions}`)
                    : null,
                ),
              ),
            )

  let editor: unknown = null
  if (selected !== '' && detailErr)
    editor = h(ErrorBox, { code: detailErr, onRetry: () => setLocalKey((k) => k + 1) })
  else if (selected !== '' && detail === null && detailLoading) editor = h(Skeleton, { cards: 3 })
  else if (selected !== '' && detail && !editing) {
    editor = [
      h(
        Card,
        { key: 'empty', title: `${detail.index} · ${detail.displayName || detail.pathTail}` },
        h(
          Empty,
          { text: t('gateway.ws.empty') },
          h(
            'div',
            { style: { marginTop: '8px' } },
            h(
              Button,
              { variant: 'primary', onClick: startConfigure },
              t('gateway.action.configure'),
            ),
          ),
        ),
      ),
    ]
  } else if (selected !== '' && detail && draft) {
    const d = draft
    const conflictBlock = conflict
      ? h(
          'div',
          { key: 'conflict', className: 'tg-banner', role: 'alert' },
          h(
            'div',
            null,
            h('div', null, t('gateway.ws.conflict')),
            conflict.showDiff && conflict.latest && baseline
              ? h(
                  'div',
                  { className: 'tg-pre' },
                  draftDiff(draftFromDetail(conflict.latest), d)
                    .map((x) => `${x.field}: ${x.before} → ${x.after}`)
                    .join('\n') || t('gateway.common.none'),
                )
              : null,
            h(
              'div',
              { className: 'tg-row-actions', style: { marginTop: '4px' } },
              h(Button, { variant: 'primary', onClick: loadLatest }, t('gateway.ws.conflict.load')),
              h(
                Button,
                {
                  variant: 'default',
                  disabled: !conflict.latest,
                  onClick: () => setConflict((c) => (c ? { ...c, showDiff: !c.showDiff } : c)),
                },
                conflict.showDiff
                  ? t('gateway.ws.conflict.hideDiff')
                  : t('gateway.ws.conflict.diff'),
              ),
            ),
          ),
        )
      : null

    const scopeBlock = h(
      'details',
      { key: 'scope', className: 'tg-scope', open: d.scope.restrict },
      h('summary', null, t('gateway.ws.scope')),
      h(
        'label',
        { className: 'tg-chip' },
        h('input', {
          type: 'checkbox',
          checked: d.scope.restrict,
          onChange: (ev: { target: { checked: boolean } }) =>
            setDraft((prev) =>
              prev ? { ...prev, scope: { ...prev.scope, restrict: ev.target.checked } } : prev,
            ),
        }),
        t('gateway.ws.scope.restrict'),
      ),
      d.scope.restrict &&
        d.scope.allowPlugins.length + d.scope.allowTools.length + d.scope.allowTags.length === 0
        ? h('p', { className: 'tg-error', role: 'alert' }, t('gateway.ws.scope.invalid'))
        : null,
      h(
        'div',
        { className: 'tg-scope-group' },
        h('div', { className: 'tg-scope-group-title' }, t('gateway.ws.scope.plugins')),
        h(
          'div',
          { className: 'tg-chips' },
          pluginIds.map((id) =>
            h(
              'label',
              { key: id, className: 'tg-chip' },
              h('input', {
                type: 'checkbox',
                checked: d.scope.allowPlugins.includes(id),
                onChange: () => toggleScope('allowPlugins', id),
              }),
              id,
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'tg-scope-group' },
        h('div', { className: 'tg-scope-group-title' }, t('gateway.ws.scope.tools')),
        h(
          'div',
          { className: 'tg-chips', style: { maxHeight: '120px', overflow: 'auto' } },
          allToolNames.map((n) =>
            h(
              'label',
              { key: n, className: 'tg-chip' },
              h('input', {
                type: 'checkbox',
                checked: d.scope.allowTools.includes(n),
                onChange: () => toggleScope('allowTools', n),
              }),
              n,
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'tg-scope-group' },
        h('div', { className: 'tg-scope-group-title' }, t('gateway.ws.scope.tags')),
        h(
          'div',
          { className: 'tg-chips' },
          allTags.map((tag) =>
            h(
              'label',
              { key: tag, className: 'tg-chip' },
              h('input', {
                type: 'checkbox',
                checked: d.scope.allowTags.includes(tag),
                onChange: () => toggleScope('allowTags', tag),
              }),
              tag,
            ),
          ),
        ),
      ),
    )

    const renderRow = (row: VRow, i: number): ReactElement => {
      const style = { top: `${i * ROW_H}px` }
      if (row.kind === 'group') {
        const groupTools = grouped.find((g) => g.plugin === row.plugin)?.tools ?? []
        const gs = groupStateOf(groupTools, d)
        const checked = gs === 'mixed' ? 'mixed' : gs === 'eligible' ? 'false' : 'true'
        const label = row.plugin === '' ? t('gateway.ws.groupNone') : row.plugin
        return h(
          'div',
          {
            key: `g:${row.plugin}`,
            className: 'tg-vrow tg-vrow--group',
            role: 'row',
            'data-row-index': i,
            tabIndex: i === focusIdx ? 0 : -1,
            onFocus: () => setFocusIdx(i),
            style,
          },
          h(
            'button',
            {
              type: 'button',
              role: 'checkbox',
              'aria-checked': checked,
              'aria-label': `${label} · ${gs === 'mixed' ? t('gateway.ws.state.mixed') : t(`gateway.ws.state.${gs}`)}`,
              className: 'tg-seg-btn',
              disabled: d.mode !== 'custom',
              onClick: (ev: { stopPropagation: () => void }) => {
                ev.stopPropagation()
                if (d.mode === 'custom') cycleGroup(row.plugin)
              },
            },
            gs === 'mixed' ? '◐' : gs === 'eligible' ? '☐' : gs === 'pinned' ? '▣' : '⊘',
          ),
          h(
            'span',
            { className: 'tg-vrow-name' },
            t('gateway.ws.group', { plugin: label, count: row.groupSize }),
          ),
          h(
            'span',
            { className: 'tg-muted' },
            gs === 'mixed' ? t('gateway.ws.state.mixed') : t(`gateway.ws.state.${gs}`),
          ),
        )
      }
      const tool = row.tool as WorkspaceDetailTool
      const st = stateOf(tool.name, d)
      const seg = (target: 'eligible' | 'pinned' | 'denied', text: string): ReactElement =>
        h(
          'button',
          {
            key: target,
            type: 'button',
            role: 'radio',
            'aria-checked': st === target ? 'true' : 'false',
            'data-state': target,
            tabIndex: -1,
            className: 'tg-seg-btn',
            disabled: d.mode !== 'custom',
            onClick: (ev: { stopPropagation: () => void }) => {
              ev.stopPropagation()
              if (d.mode !== 'custom') return
              setFocusIdx(i)
              setToolState(tool.name, target)
            },
          },
          text,
        )
      const showSuggestion = tool.suggestion !== undefined && d.autoPullMode !== 'off'
      return h(
        'div',
        {
          key: `t:${tool.name}`,
          className: `tg-vrow${tool.eligibleByScope ? '' : ' tg-vrow--out'}`,
          role: 'row',
          'data-row-index': i,
          tabIndex: i === focusIdx ? 0 : -1,
          onFocus: () => setFocusIdx(i),
          style,
        },
        h(
          'span',
          { className: 'tg-vrow-name', title: tool.name },
          tool.name,
          tool.managed
            ? null
            : h('span', { key: 'um', className: 'tg-muted' }, ` · ${t('gateway.pool.unmanaged')}`),
          tool.eligibleByScope
            ? null
            : h(
                'span',
                { key: 'os', title: t('gateway.ws.outOfScope') },
                ' ',
                h(Badge, { kind: 'warning' }, t('gateway.ws.outOfScope')),
              ),
          tool.available
            ? null
            : h(
                'span',
                { key: 'na' },
                ' ',
                h(Badge, { kind: 'danger' }, t('gateway.ws.unavailable')),
              ),
        ),
        showSuggestion && tool.suggestion
          ? h(
              'span',
              { className: 'tg-chips', style: { flex: '0 1 auto' } },
              h(
                'span',
                { key: 'sg', className: 'tg-badge tg-badge--info' },
                t('gateway.ws.suggestion', {
                  sessions: tool.suggestion.sessions,
                  calls: tool.suggestion.calls,
                }),
              ),
              h(
                'button',
                {
                  key: 'acc',
                  type: 'button',
                  className: 'tg-btn tg-btn--ghost',
                  disabled: dirty || busySug !== null,
                  title: dirty ? t('gateway.ws.save.paused') : undefined,
                  onClick: (ev: { stopPropagation: () => void }) => {
                    ev.stopPropagation()
                    actSuggestion(tool.name, 'accept')
                  },
                },
                t('gateway.action.accept'),
              ),
              h(
                'button',
                {
                  key: 'dis',
                  type: 'button',
                  className: 'tg-btn tg-btn--ghost',
                  disabled: dirty || busySug !== null,
                  title: dirty ? t('gateway.ws.save.paused') : undefined,
                  onClick: (ev: { stopPropagation: () => void }) => {
                    ev.stopPropagation()
                    actSuggestion(tool.name, 'dismiss')
                  },
                },
                t('gateway.action.dismiss'),
              ),
            )
          : null,
        h('span', { className: 'tg-vrow-tags', title: tool.tags.join(', ') }, tool.tags.join(', ')),
        h(
          'span',
          { className: 'tg-vrow-tokens' },
          tool.tokens === null ? '—' : String(tool.tokens),
        ),
        h(
          'span',
          { className: 'tg-vrow-seg', role: 'radiogroup', 'aria-label': tool.name },
          seg('eligible', t('gateway.ws.state.eligible')),
          seg('pinned', t('gateway.ws.state.pinned')),
          seg('denied', t('gateway.ws.state.denied')),
        ),
      )
    }

    const windowRows: ReactElement[] = []
    for (let i = start; i < end; i += 1) {
      const row = rows[i]
      if (row) windowRows.push(renderRow(row, i))
    }

    const conflictsView =
      preview && preview.conflicts.length > 0
        ? h(
            'ul',
            { key: 'cf', className: 'tg-list' },
            preview.conflicts.map((c, i) =>
              h('li', { key: `${c.tool}-${c.code}-${i}` }, `${c.tool}：${reasonLabel(c.code)}`),
            ),
          )
        : null
    const conflictHint =
      preview && preview.conflicts.some((c) => c.code === 'WORKSPACE_PINNED_OVER_BUDGET')
        ? h('p', { key: 'ob', className: 'tg-error' }, t('gateway.ws.preview.overBudget'))
        : null
    const unmatchedList = preview?.unmatched
      ? [...preview.unmatched.plugins, ...preview.unmatched.tools, ...preview.unmatched.tags]
      : []

    editor = [
      degraded
        ? h(
            'div',
            { key: 'deg', className: 'tg-banner', role: 'status' },
            t(`gateway.wsDegraded.${degraded}`),
          )
        : null,
      conflictBlock,
      h(
        Card,
        {
          key: 'head',
          title: `${detail.index} · ${detail.displayName || detail.pathTail}`,
          actions: h(
            'div',
            { className: 'tg-row-actions' },
            dirty
              ? h(Badge, { key: 'paused', kind: 'warning' }, t('gateway.ws.save.paused'))
              : null,
            h(
              Button,
              {
                key: 'del',
                variant: 'ghost',
                disabled: saving,
                onClick: () => setConfirmDelete(true),
              },
              t('gateway.action.restoreInherit'),
            ),
          ),
        },
        h(
          'div',
          {
            className: 'tg-ws-toolbar',
            role: 'group',
            'aria-label': t('gateway.ws.modeLabel'),
          },
          h('span', { className: 'tg-muted' }, t('gateway.ws.modeLabel')),
          h(
            'button',
            {
              type: 'button',
              className: 'tg-ws-pill',
              'aria-pressed': d.mode === 'custom',
              onClick: () =>
                setDraft((prev) =>
                  prev && prev.mode !== 'custom' ? { ...prev, mode: 'custom' } : prev,
                ),
            },
            t('gateway.ws.custom'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tg-ws-pill',
              'aria-pressed': d.mode === 'inherit',
              onClick: () =>
                setDraft((prev) =>
                  prev && prev.mode !== 'inherit' ? { ...prev, mode: 'inherit' } : prev,
                ),
            },
            t('gateway.ws.inherit'),
          ),
          d.mode === 'inherit'
            ? h('span', { className: 'tg-muted' }, t('gateway.ws.modeInheritNote'))
            : null,
        ),
        d.mode === 'custom'
          ? h(
              'div',
              { className: 'tg-ws-toolbar' },
              h('span', { className: 'tg-muted' }, t('gateway.ws.autoPull.label')),
              h(
                'select',
                {
                  className: 'tg-select',
                  'aria-label': t('gateway.ws.autoPull.label'),
                  value: d.autoPullMode,
                  onChange: (ev: { target: { value: string } }) =>
                    setDraft((prev) =>
                      prev ? { ...prev, autoPullMode: ev.target.value as AutoPullMode } : prev,
                    ),
                },
                h('option', { value: 'off' }, t('gateway.ws.autoPull.off')),
                h('option', { value: 'suggest' }, t('gateway.ws.autoPull.suggest')),
                h('option', { value: 'auto' }, t('gateway.ws.autoPull.auto')),
              ),
              d.autoPullMode === 'auto'
                ? h(
                    'span',
                    { className: 'tg-muted' },
                    t('gateway.ws.autoPull.autoNote', {
                      max: detail.autoPull.effective.maxPerWeek,
                    }),
                  )
                : null,
            )
          : null,
        d.mode === 'custom' ? scopeBlock : null,
        h('div', { className: 'tg-muted', style: { marginBottom: '6px' } }, t('gateway.ws.kbHint')),
        rows.length === 0
          ? h(Empty, { text: t('gateway.pool.empty') })
          : h(
              'div',
              {
                className: 'tg-vlist',
                ref: listRef,
                role: 'grid',
                'aria-label': t('gateway.ws.col.name'),
                'aria-rowcount': rows.length,
                tabIndex: -1,
                onScroll: (ev: { currentTarget: { scrollTop: number } }) =>
                  setScrollTop(ev.currentTarget.scrollTop),
                onKeyDown: onListKeyDown,
              },
              h(
                'div',
                { className: 'tg-vlist-inner', style: { height: `${rows.length * ROW_H}px` } },
                windowRows,
              ),
            ),
      ),
      h(
        Card,
        { key: 'preview', title: t('gateway.ws.preview') },
        preview
          ? [
              h(
                'p',
                { key: 'sum' },
                `${t('gateway.ws.preview.summary', { pinned: preview.pinnedCount, denied: preview.deniedCount, eligible: preview.eligibleCount })} · ${t('gateway.ws.preview.seed', { tools: preview.seedCount ?? preview.pinnedCount, tokens: preview.seedTokens, ratio: Math.round(preview.savedRatio * 100) })}`,
              ),
              conflictHint,
              conflictsView,
              h(
                'p',
                { key: 'um', className: 'tg-muted' },
                unmatchedList.length > 0
                  ? t('gateway.ws.preview.unmatched', { list: unmatchedList.join(', ') })
                  : t('gateway.ws.preview.unmatchedEmpty'),
              ),
            ]
          : null,
      ),
      dirty
        ? h(
            'div',
            { key: 'savebar', className: 'tg-savebar' },
            h(
              Button,
              { variant: 'primary', disabled: saving || conflict !== null, onClick: save },
              t('gateway.ws.save', { n: changes }),
            ),
            h(
              Button,
              {
                variant: 'default',
                disabled: saving,
                onClick: () => {
                  if (baseline) setDraft(cloneDraft(baseline))
                  setConflict(null)
                },
              },
              t('gateway.action.cancel'),
            ),
            h(
              'span',
              { className: 'tg-savebar-hint' },
              limits.applyMode === 'immediate'
                ? t('gateway.ws.save.hintImmediate')
                : t('gateway.ws.save.hint'),
            ),
          )
        : null,
    ]
  }

  return h(
    'div',
    null,
    listArea,
    degraded
      ? h('div', { className: 'tg-banner', role: 'status' }, t(`gateway.wsDegraded.${degraded}`))
      : null,
    editor as never,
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
