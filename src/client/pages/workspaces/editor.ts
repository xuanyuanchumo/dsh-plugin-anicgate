/** v1.36：工作空间页编辑器视图（从 pages/Workspaces.ts 拆分）：空态/冲突/模式与自动拉取/scope/虚拟矩阵/预览/保存栏纯视图渲染。 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { reasonLabel } from '../../i18n/reasons.js'
import { Badge, Button, Card, Empty, ErrorBox, Skeleton } from '../../ui.js'
import type { AutoPullMode, WorkspaceDetail, WorkspacePreview } from '../../types.js'
import { MatrixRow } from './matrix-row.js'
import { ScopeEditor } from './scope-editor.js'
import type { WorkspaceGroup } from './actions.js'
import {
  ROW_H,
  cloneDraft,
  draftDiff,
  draftFromDetail,
  type Draft,
  type Limits,
  type VRow,
} from './model.js'

export interface WorkspaceEditorInput {
  props: { onNavigate?: (tab: 'pool' | 'session') => void }
  selected: string
  detailErr: string | null
  detail: WorkspaceDetail | null
  detailLoading: boolean
  editing: boolean
  degraded: string | null
  draft: Draft | null
  baseline: Draft | null
  conflict: { latest: WorkspaceDetail | null; showDiff: boolean } | null
  dirty: boolean
  saving: boolean
  busySug: string | null
  changes: number
  limits: Limits
  preview: WorkspacePreview | null
  rows: VRow[]
  start: number
  end: number
  focusIdx: number
  grouped: WorkspaceGroup[]
  pluginIds: string[]
  allToolNames: string[]
  allTags: string[]
  listRef: { current: HTMLDivElement | null }
  setFocusIdx: (value: number | ((prev: number) => number)) => void
  setFollowFocus: (value: boolean | ((prev: boolean) => boolean)) => void
  cycleGroup: (plugin: string) => void
  setToolState: (name: string, target: 'eligible' | 'pinned' | 'denied') => void
  actSuggestion: (tool: string, action: 'accept' | 'dismiss') => void
  setDraft: (value: Draft | null | ((prev: Draft | null) => Draft | null)) => void
  toggleScope: (field: 'allowPlugins' | 'allowTools' | 'allowTags', value: string) => void
  setScrollTop: (value: number | ((prev: number) => number)) => void
  onListKeyDown: (ev: { key: string; shiftKey: boolean; preventDefault: () => void }) => void
  setConfirmDelete: (value: boolean | ((prev: boolean) => boolean)) => void
  setLocalKey: (value: number | ((prev: number) => number)) => void
  setConflict: (
    value:
      | { latest: WorkspaceDetail | null; showDiff: boolean }
      | null
      | ((
          prev: { latest: WorkspaceDetail | null; showDiff: boolean } | null,
        ) => { latest: WorkspaceDetail | null; showDiff: boolean } | null),
  ) => void
  save: () => void
  loadLatest: () => void
  startConfigure: () => void
}

/** 渲染编辑器分支（与拆分前 editor 变量语义一致）；无 hooks，由页面传入全部状态与动作。 */
export function renderWorkspaceEditor(input: WorkspaceEditorInput): unknown {
  const {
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
    setLocalKey,
    setConflict,
    save,
    loadLatest,
    startConfigure,
  } = input
  let editor: unknown = null
  if (selected !== '' && detailErr)
    editor = h(ErrorBox, { code: detailErr, onRetry: () => setLocalKey((k) => k + 1) })
  else if (selected !== '' && detail === null && detailLoading) editor = h(Skeleton, { cards: 3 })
  else if (selected !== '' && detail && !editing) {
    editor = [
      h(
        Card,
        { key: 'empty', title: `${detail.index} · ${detail.displayName || detail.pathTail}` },
        detail.hostWorkspace
          ? h(
              'p',
              { className: 'tg-inline-note', 'data-ws-host-detail': 'true' },
              t('gateway.ws.hostWorkspaceDetail', {
                title: detail.hostWorkspace.title,
                sessions: detail.hostWorkspace.sessionCount,
              }),
            )
          : null,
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

    const windowRows: ReactElement[] = []
    for (let i = start; i < end; i += 1) {
      const row = rows[i]
      if (row)
        windowRows.push(
          h(MatrixRow, {
            key: `${row.kind}:${row.kind === 'group' ? row.plugin : (row.tool?.name ?? '')}`,
            row,
            index: i,
            focusIdx,
            draft: d,
            grouped,
            dirty,
            saving,
            busySug,
            onFocusRow: (idx: number) => {
              setFocusIdx(idx)
              setFollowFocus(true)
            },
            onCycleGroup: cycleGroup,
            onSetToolState: setToolState,
            onActSuggestion: actSuggestion,
          }),
        )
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
            props.onNavigate
              ? h(
                  Button,
                  { key: 'pool', variant: 'ghost', onClick: () => props.onNavigate?.('pool') },
                  t('gateway.session.openPool'),
                )
              : null,
            props.onNavigate
              ? h(
                  Button,
                  {
                    key: 'session',
                    variant: 'ghost',
                    onClick: () => props.onNavigate?.('session'),
                  },
                  t('gateway.overview.action.session'),
                )
              : null,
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
        d.mode === 'custom'
          ? h(ScopeEditor, {
              scope: d.scope,
              pluginIds,
              allToolNames,
              allTags,
              onRestrictChange: (checked: boolean) =>
                setDraft((prev) =>
                  prev ? { ...prev, scope: { ...prev.scope, restrict: checked } } : prev,
                ),
              onToggle: toggleScope,
            })
          : null,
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
                onScroll: (ev: { currentTarget: { scrollTop: number } }) => {
                  setScrollTop(ev.currentTarget.scrollTop)
                  setFollowFocus(false)
                },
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
  return editor
}
