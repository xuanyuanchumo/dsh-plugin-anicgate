/**
 * v1.30：工作空间 scope 折叠编辑区（从 client/pages/Workspaces.ts 拆分的展示组件）。
 * 限制开关、空集校验、插件/工具/标签三组复选芯片与未匹配提示；状态由父组件草稿持有。
 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Badge } from '../../ui.js'
import type { WorkspaceScope } from '../../types.js'

export type ScopeField = 'allowPlugins' | 'allowTools' | 'allowTags'

export interface ScopeEditorProps {
  scope: WorkspaceScope
  pluginIds: string[]
  allToolNames: string[]
  allTags: string[]
  onRestrictChange: (checked: boolean) => void
  onToggle: (field: ScopeField, value: string) => void
}

export function ScopeEditor(props: ScopeEditorProps): ReactElement {
  const { scope } = props
  const scopePlugins = Array.from(new Set([...props.pluginIds, ...scope.allowPlugins])).sort()
  const scopeTools = Array.from(new Set([...props.allToolNames, ...scope.allowTools])).sort()
  const scopeTags = Array.from(new Set([...props.allTags, ...scope.allowTags])).sort()
  const pluginSet = new Set(props.pluginIds)
  const toolSet = new Set(props.allToolNames)
  const tagSet = new Set(props.allTags)
  const chip = (value: string, matched: boolean): Array<ReactElement | null> => [
    h('span', { key: 'v' }, value),
    matched
      ? null
      : h(
          'span',
          { key: 'u' },
          ' ',
          h(Badge, { kind: 'warning' }, t('gateway.ws.scope.unmatched')),
        ),
  ]
  const group = (
    title: string,
    values: string[],
    selected: string[],
    field: ScopeField,
    has: (v: string) => boolean,
    style?: Record<string, string>,
  ): ReactElement =>
    h(
      'div',
      { className: 'tg-scope-group' },
      h('div', { className: 'tg-scope-group-title' }, title),
      h(
        'div',
        { className: 'tg-chips', ...(style ? { style } : {}) },
        values.map((v) =>
          h(
            'label',
            { key: v, className: 'tg-chip' },
            h('input', {
              type: 'checkbox',
              checked: selected.includes(v),
              onChange: () => props.onToggle(field, v),
            }),
            ...chip(v, has(v)),
          ),
        ),
      ),
    )
  return h(
    'details',
    { key: 'scope', className: 'tg-scope', open: scope.restrict },
    h('summary', null, t('gateway.ws.scope')),
    h(
      'label',
      { className: 'tg-chip' },
      h('input', {
        type: 'checkbox',
        checked: scope.restrict,
        onChange: (ev: { target: { checked: boolean } }) =>
          props.onRestrictChange(ev.target.checked),
      }),
      t('gateway.ws.scope.restrict'),
    ),
    scope.restrict &&
      scope.allowPlugins.length + scope.allowTools.length + scope.allowTags.length === 0
      ? h('p', { className: 'tg-error', role: 'alert' }, t('gateway.ws.scope.invalid'))
      : null,
    group(t('gateway.ws.scope.plugins'), scopePlugins, scope.allowPlugins, 'allowPlugins', (v) =>
      pluginSet.has(v),
    ),
    group(
      t('gateway.ws.scope.tools'),
      scopeTools,
      scope.allowTools,
      'allowTools',
      (v) => toolSet.has(v),
      { maxHeight: '120px', overflow: 'auto' },
    ),
    group(t('gateway.ws.scope.tags'), scopeTags, scope.allowTags, 'allowTags', (v) =>
      tagSet.has(v),
    ),
  )
}
