/** 解释抽屉：固定顺序 状态 → 原因链 → 下一步建议 → 操作按钮（UX-2 / 14 §3.3）。 */
import { h, type ReactElement } from './react.js'
import { t } from './i18n/dict.js'
import { reasonLabel } from './i18n/reasons.js'
import { Badge, Button, Drawer, ErrorBox, Skeleton } from './ui.js'
import type { ToolExplain } from './types.js'

export interface ExplainAction {
  label: string
  variant?: 'primary' | 'danger' | 'default'
  onClick: () => void
}

export function ExplainDrawer(props: {
  tool: string
  loading: boolean
  error: string | null
  explain: ToolExplain | null
  actions: ExplainAction[]
  onClose: () => void
}): ReactElement {
  const ex = props.explain
  let body: unknown
  if (props.loading && !ex) body = h(Skeleton, { cards: 2 })
  else if (props.error) body = h(ErrorBox, { code: props.error })
  else if (ex) {
    const stateKind =
      ex.state === 'active'
        ? 'success'
        : ex.state === 'denied'
          ? 'danger'
          : ex.state === 'suspended'
            ? 'warning'
            : 'muted'
    const stateText = t(`gateway.pool.state.${ex.state === 'unknown' ? 'absent' : ex.state}`)
    body = [
      h(
        'div',
        { key: 'state', className: 'tg-section' },
        h('h4', { className: 'tg-section-title' }, t('gateway.explain.state')),
        h(
          'div',
          { className: 'tg-row-actions' },
          h(Badge, { key: 's', kind: stateKind }, `${stateText}（${ex.state}）`),
          h(
            Badge,
            { key: 'p', kind: ex.inPool ? 'success' : 'muted' },
            `${t('gateway.explain.inPool')}: ${ex.inPool ? t('gateway.common.yes') : t('gateway.common.no')}`,
          ),
          h(
            Badge,
            { key: 'm', kind: ex.managed ? 'success' : 'muted' },
            `${t('gateway.explain.managed')}: ${ex.managed ? t('gateway.common.yes') : t('gateway.common.no')}`,
          ),
          h(
            Badge,
            { key: 'b', kind: ex.baseCandidate ? 'info' : 'muted' },
            `${t('gateway.explain.baseCandidate')}: ${ex.baseCandidate ? t('gateway.common.yes') : t('gateway.common.no')}`,
          ),
        ),
      ),
      h(
        'div',
        { key: 'chain', className: 'tg-section' },
        h('h4', { className: 'tg-section-title' }, t('gateway.explain.chain')),
        h(
          'ul',
          { className: 'tg-list' },
          ex.unlock
            ? h(
                'li',
                { key: 'u' },
                `${t('gateway.explain.rank', { rank: ex.unlock.triggerRank })} · ${t('gateway.explain.score', { score: ex.unlock.score.toFixed(2) })}`,
              )
            : h('li', { key: 'u-none', className: 'tg-muted' }, t('gateway.common.none')),
          ...(ex.unlock?.signals ?? []).map((sig, i) =>
            h(
              'li',
              { key: `sig-${i}` },
              `${t('gateway.explain.signals')}: ${sig.kind} (+${sig.weight})`,
            ),
          ),
          ex.blocked
            ? h(
                'li',
                { key: 'blocked' },
                `${t('gateway.explain.blocked')}: ${reasonLabel(ex.blocked.code)}`,
              )
            : null,
        ),
      ),
      h(
        'div',
        { key: 'next', className: 'tg-section' },
        h('h4', { className: 'tg-section-title' }, t('gateway.explain.next')),
        h('p', { className: 'tg-muted' }, ex.nextStepHint),
      ),
      h(
        'div',
        { key: 'actions', className: 'tg-section' },
        h('h4', { className: 'tg-section-title' }, t('gateway.explain.actions')),
        h(
          'div',
          { className: 'tg-row-actions' },
          props.actions.map((a, i) =>
            h(
              Button,
              { key: `a-${i}`, variant: a.variant ?? 'default', onClick: a.onClick },
              a.label,
            ),
          ),
        ),
      ),
    ]
  } else body = h('p', { className: 'tg-muted' }, t('gateway.common.none'))

  return h(
    Drawer,
    { title: t('gateway.explain.title', { tool: props.tool }), onClose: props.onClose },
    body as never,
  )
}
