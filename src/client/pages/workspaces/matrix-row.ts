/**
 * v1.31：工作空间三态矩阵行渲染组件（从 client/pages/Workspaces.ts 拆分的展示域）。
 * 负责插件组行（混合/允许/常驻/禁止四态）与工具行（名称/徽标/建议操作/标签/token/三段状态按钮）；
 * 不持有业务状态，所有变更经 props 回调交由页面处理。
 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Badge } from '../../ui.js'
import { ROW_H, groupStateOf, stateOf, type Draft, type VRow } from './model.js'
import type { WorkspaceDetailTool } from '../../types.js'

export interface MatrixGroup {
  plugin: string
  tools: WorkspaceDetailTool[]
}

export interface MatrixRowProps {
  row: VRow
  index: number
  focusIdx: number
  draft: Draft
  grouped: MatrixGroup[]
  dirty: boolean
  saving: boolean
  busySug: string | null
  onFocusRow: (index: number) => void
  onCycleGroup: (plugin: string) => void
  onSetToolState: (name: string, target: 'eligible' | 'pinned' | 'denied') => void
  onActSuggestion: (name: string, action: 'accept' | 'dismiss') => void
}

export function MatrixRow(props: MatrixRowProps): ReactElement {
  const { row, index: i, focusIdx, draft, grouped, dirty, saving, busySug } = props
  const style = { top: `${i * ROW_H}px` }
  const focusRow = (): void => props.onFocusRow(i)

  if (row.kind === 'group') {
    const groupTools = grouped.find((g) => g.plugin === row.plugin)?.tools ?? []
    const gs = groupStateOf(groupTools, draft)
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
        onFocus: focusRow,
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
          disabled: draft.mode !== 'custom',
          onClick: (ev: { stopPropagation: () => void }) => {
            ev.stopPropagation()
            if (draft.mode === 'custom') props.onCycleGroup(row.plugin)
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
  const st = stateOf(tool.name, draft)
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
        disabled: draft.mode !== 'custom',
        onClick: (ev: { stopPropagation: () => void }) => {
          ev.stopPropagation()
          if (draft.mode !== 'custom') return
          props.onFocusRow(i)
          props.onSetToolState(tool.name, target)
        },
      },
      text,
    )
  const showSuggestion = tool.suggestion !== undefined && draft.autoPullMode !== 'off'
  return h(
    'div',
    {
      key: `t:${tool.name}`,
      className: `tg-vrow${tool.eligibleByScope ? '' : ' tg-vrow--out'}`,
      role: 'row',
      'data-row-index': i,
      tabIndex: i === focusIdx ? 0 : -1,
      onFocus: focusRow,
      style,
    },
    h(
      'span',
      { className: 'tg-vrow-name', title: tool.name },
      tool.name,
      tool.managed
        ? null
        : h(
            'span',
            {
              key: 'um',
              className: 'tg-muted',
              title: tool.inferred ? t('gateway.pool.inferredTitle') : undefined,
            },
            ` · ${t(tool.inferred ? 'gateway.pool.inferred' : 'gateway.pool.unmanaged')}`,
          ),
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
        : h('span', { key: 'na' }, ' ', h(Badge, { kind: 'danger' }, t('gateway.ws.unavailable'))),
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
              disabled: dirty || saving || busySug !== null,
              title: dirty ? t('gateway.ws.save.paused') : undefined,
              onClick: (ev: { stopPropagation: () => void }) => {
                ev.stopPropagation()
                props.onActSuggestion(tool.name, 'accept')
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
              disabled: dirty || saving || busySug !== null,
              title: dirty ? t('gateway.ws.save.paused') : undefined,
              onClick: (ev: { stopPropagation: () => void }) => {
                ev.stopPropagation()
                props.onActSuggestion(tool.name, 'dismiss')
              },
            },
            t('gateway.action.dismiss'),
          ),
        )
      : null,
    h('span', { className: 'tg-vrow-tags', title: tool.tags.join(', ') }, tool.tags.join(', ')),
    h('span', { className: 'tg-vrow-tokens' }, tool.tokens === null ? '—' : String(tool.tokens)),
    h(
      'span',
      { className: 'tg-vrow-seg', role: 'radiogroup', 'aria-label': tool.name },
      seg('eligible', t('gateway.ws.state.eligible')),
      seg('pinned', t('gateway.ws.state.pinned')),
      seg('denied', t('gateway.ws.state.denied')),
    ),
  )
}
