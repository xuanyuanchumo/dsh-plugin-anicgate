/** v1.34：总览页预算与稳定度卡片（从 pages/Overview.ts 拆分）：纯展示，派生指标与回调由视图注入。 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Badge, Button, Card, ErrorBox, ProgressBar } from '../../ui.js'
import type { GatewayStatus } from '../../types.js'

export type OverviewNavTab = 'workspaces' | 'pool' | 'session' | 'audit' | 'diagnostics' | 'config'
export type OverviewSession = NonNullable<GatewayStatus['session']>
export type OverviewNavButton = (tab: OverviewNavTab, labelKey: string) => ReactElement | undefined

export interface BudgetCardProps {
  session: GatewayStatus['session']
  openAdmission: boolean
  budgetDynamic: boolean
  tokenUsed: number
  effectiveTokens: number
  effectiveTools: number
  maxActiveTools: number
  maxActiveTokens: number
  tokenWarn: boolean
  modelVisibleCount: number
  hostExemptCount: number
  ptcBypass: boolean
  poolTokenTotal: number
  activationSources: OverviewSession['activationSources']
  cfgErr: string | null
  navButton: OverviewNavButton
  onRetry: () => void
}

export function BudgetCard(props: BudgetCardProps): ReactElement {
  const {
    session,
    openAdmission,
    budgetDynamic,
    tokenUsed,
    effectiveTokens,
    effectiveTools,
    maxActiveTools,
    maxActiveTokens,
    tokenWarn,
    modelVisibleCount,
    hostExemptCount,
    ptcBypass,
    poolTokenTotal,
    activationSources,
    cfgErr,
    navButton,
    onRetry,
  } = props
  return h(
    Card,
    {
      title: t('gateway.overview.budget'),
      actions: navButton('session', 'gateway.overview.action.session'),
    },
    session
      ? [
          h(
            'div',
            { key: 'badges', className: 'tg-row-actions', style: { marginBottom: '6px' } },
            h(
              Badge,
              {
                key: 'kind',
                kind: openAdmission ? 'success' : budgetDynamic ? 'info' : 'muted',
              },
              openAdmission
                ? t('gateway.overview.admission.open')
                : budgetDynamic
                  ? t('gateway.overview.budget.dynamic')
                  : t('gateway.overview.budget.static'),
            ),
            !openAdmission
              ? h(
                  Badge,
                  { key: 'visible', kind: 'muted' },
                  t('gateway.overview.modelVisible', {
                    count: modelVisibleCount,
                    exempt: hostExemptCount,
                  }),
                )
              : null,
            ptcBypass
              ? h(Badge, { key: 'ptc', kind: 'warning' }, t('gateway.session.ptcBypass'))
              : null,
            !openAdmission &&
              !ptcBypass &&
              session.promotedTools &&
              session.promotedTools.length > 0
              ? h(
                  Badge,
                  { key: 'promoted', kind: 'muted' },
                  t('gateway.overview.budget.promoted', {
                    count: session.promotedTools.length,
                  }),
                )
              : null,
          ),
          ptcBypass
            ? h(
                'p',
                { key: 'ptcNote', className: 'tg-muted' },
                t('gateway.overview.budget.ptcBypass'),
              )
            : openAdmission
              ? h(
                  'div',
                  { key: 'openBody' },
                  h(
                    'p',
                    { key: 'line' },
                    t('gateway.overview.budget.observing', { used: tokenUsed }),
                  ),
                  h(ProgressBar, {
                    key: 'bar',
                    value: tokenUsed,
                    max: Math.max(1, poolTokenTotal, tokenUsed),
                    warn: false,
                    label: 'tokens',
                  }),
                  h(
                    'div',
                    { key: 'meta', className: 'tg-kv', style: { marginTop: '6px' } },
                    h('span', { className: 'tg-kv-k' }, 'modelVisible'),
                    h(
                      'span',
                      { className: 'tg-kv-v' },
                      t('gateway.overview.modelVisible', {
                        count: modelVisibleCount,
                        exempt: hostExemptCount,
                      }),
                    ),
                  ),
                  activationSources
                    ? h(
                        'div',
                        { key: 'sources', className: 'tg-chips', style: { marginTop: '6px' } },
                        h(
                          Badge,
                          { key: 'src-base', kind: 'info' },
                          t('gateway.overview.sources.base', { count: activationSources.base }),
                        ),
                        h(
                          Badge,
                          { key: 'src-manual', kind: 'info' },
                          t('gateway.overview.sources.manual', {
                            count: activationSources.manual,
                          }),
                        ),
                        h(
                          Badge,
                          { key: 'src-feedback', kind: 'info' },
                          t('gateway.overview.sources.feedback', {
                            count: activationSources.feedback,
                          }),
                        ),
                      )
                    : null,
                  session.hostExemptVisibleNames && session.hostExemptVisibleNames.length > 0
                    ? h(
                        'p',
                        { key: 'exempt', className: 'tg-inline-note' },
                        `hostExempt: ${session.hostExemptVisibleNames.join(', ')}`,
                      )
                    : null,
                )
              : h(
                  'div',
                  { key: 'body' },
                  h(
                    'p',
                    { key: 'line' },
                    t('gateway.overview.budget.used', {
                      used: tokenUsed,
                      max: effectiveTokens,
                    }),
                  ),
                  h(ProgressBar, {
                    key: 'bar',
                    value: tokenUsed,
                    max: Math.max(1, effectiveTokens),
                    warn: tokenWarn,
                    label: 'tokens',
                  }),
                  h(
                    'div',
                    { key: 'meta', className: 'tg-kv', style: { marginTop: '6px' } },
                    h('span', { className: 'tg-kv-k' }, 'activeSet'),
                    h(
                      'span',
                      { className: 'tg-kv-v' },
                      `${session.activeSet.length} / ${effectiveTools}`,
                    ),
                  ),
                  h(
                    'p',
                    { key: 'caps', className: 'tg-inline-note' },
                    t('gateway.overview.budget.caps', {
                      tools: effectiveTools,
                      tokens: effectiveTokens,
                      maxTools: maxActiveTools,
                      maxTokens: maxActiveTokens,
                    }),
                  ),
                  session.overBudget && !openAdmission
                    ? h(
                        'div',
                        {
                          key: 'over',
                          className: 'tg-banner tg-banner--danger',
                          role: 'status',
                        },
                        t('gateway.overview.budget.over'),
                      )
                    : null,
                ),
        ]
      : h('p', { key: 'empty', className: 'tg-muted' }, t('gateway.overview.budget.noData')),
    cfgErr
      ? h(
          'div',
          { key: 'cfgerr', className: 'tg-row-actions' },
          h(ErrorBox, { code: cfgErr }),
          h(Button, { variant: 'default', onClick: () => onRetry() }, t('gateway.config.retry')),
        )
      : null,
  )
}

export interface StabilityCardProps {
  session: GatewayStatus['session']
  navButton: OverviewNavButton
}

export function StabilityCard(props: StabilityCardProps): ReactElement {
  const { session, navButton } = props
  return h(
    Card,
    {
      title: t('gateway.overview.stability'),
      actions: navButton('audit', 'gateway.overview.action.audit'),
    },
    session
      ? [
          h(
            'div',
            { key: 'fp', className: 'tg-kv' },
            h('span', { className: 'tg-kv-k' }, t('gateway.overview.stability.fingerprint')),
            h(
              'span',
              { className: 'tg-kv-v', title: session.fingerprint },
              session.fingerprint ? session.fingerprint.slice(0, 12) : '—',
            ),
          ),
          h(
            'div',
            { key: 'st', className: 'tg-kv' },
            h('span', { className: 'tg-kv-k' }, t('gateway.overview.stability.streak')),
            h('span', { className: 'tg-kv-v' }, String(session.cacheHitStreak)),
          ),
          h(
            'div',
            { key: 'ch', className: 'tg-kv' },
            h('span', { className: 'tg-kv-k' }, t('gateway.overview.stability.changes')),
            h('span', { className: 'tg-kv-v' }, String(session.fingerprintChanges)),
          ),
          h(
            'div',
            { key: 'cd', className: 'tg-kv' },
            h('span', { className: 'tg-kv-k' }, t('gateway.overview.stability.cooldown')),
            h('span', { className: 'tg-kv-v' }, String(session.cooldownRemaining)),
          ),
        ]
      : h('p', { key: 'none', className: 'tg-muted' }, t('gateway.overview.stability.none')),
  )
}
