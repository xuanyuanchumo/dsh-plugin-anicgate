/** v1.34：总览页派生指标与主视图（从 pages/Overview.ts 拆分）：能力/池/工作空间卡片 + 预算/稳定度卡片组合。 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Badge, Button, Card, ProgressBar } from '../../ui.js'
import type { ConfigEnvelope, GatewayStatus } from '../../types.js'
import { BudgetCard, StabilityCard, type OverviewNavButton, type OverviewNavTab } from './budget.js'
import { WorkflowCard } from './workflow.js'

const CAP_KEYS: Array<keyof GatewayStatus['gateway']['capabilities']> = [
  'restrict',
  'guard',
  'preExecute',
  'toolsChange',
  'preStep',
  'getAll',
  'schemas',
  'rootRead',
  'deferLoading',
  'tokenCounter',
  'webServer',
  'workingDirectory',
  'agentPresets',
  'workspaceRegistry',
]

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export interface OverviewViewProps {
  status: GatewayStatus
  cfg: ConfigEnvelope | null
  cfgErr: string | null
  retryIn: number
  sessionsCount?: number
  defaultSessionIdx?: string
  onPickSession?: () => void
  onNavigate?: (tab: OverviewNavTab) => void
  onRetry: () => void
}

export function OverviewView(props: OverviewViewProps): ReactElement {
  const { status, cfg, cfgErr, retryIn, onNavigate, onRetry } = props
  const navButton: OverviewNavButton = (tab, labelKey) =>
    onNavigate
      ? h(Button, { variant: 'ghost', onClick: () => onNavigate(tab) }, t(labelKey))
      : undefined
  const gw = status.gateway
  const effectiveMode = gw.effectiveMode ?? gw.mode
  const pool = status.pool
  const ws = gw.workspaces
  const session = status.session
  const rawCfg = (cfg?.config ?? {}) as Record<string, unknown>
  const maxActiveTokens = num(rawCfg.maxActiveTokens, 12000)
  const maxActiveTools = num(rawCfg.maxActiveTools, 60)
  const tokenWarnRatio = num(rawCfg.tokenWarnRatio, 0.8)
  const tokenUsed = session?.tokenEstimate ?? 0
  const ptcBypass = Boolean(session?.ptcBypass)
  // v1.24：开放准入下预算仅作观测，不显示上限配额、告警或超预算。
  const admission =
    session?.admissionPolicy ??
    gw.admissionPolicy ??
    (rawCfg.admissionPolicy === 'legacy-cap' ? 'legacy-cap' : 'open')
  const openAdmission = admission === 'open'
  const activationSources = session?.activationSources
  const modelVisibleCount =
    session?.modelVisibleCount ?? session?.visibleCount ?? session?.activeSet.length ?? 0
  const hostExemptCount = session?.hostExemptVisibleCount ?? 0
  // v1.23：预算仪表优先使用会话当步有效动态预算（受静态上限约束），PTC 直通不显示预算占用。
  const effectiveTokens =
    session && !ptcBypass ? (session.budgetTokens ?? maxActiveTokens) : maxActiveTokens
  const effectiveTools =
    session && !ptcBypass ? (session.budgetTools ?? maxActiveTools) : maxActiveTools
  const budgetDynamic = !openAdmission && Boolean(session?.budgetDynamic)
  const tokenWarn =
    !openAdmission &&
    !ptcBypass &&
    effectiveTokens > 0 &&
    tokenUsed >= effectiveTokens * tokenWarnRatio
  const featureBadges: Array<[string, boolean]> = [
    ['presetAware', rawCfg.presetAwareEnabled !== false],
    ['dynamicBase', rawCfg.dynamicBaseEnabled !== false],
    ['dynamicBudget', rawCfg.dynamicBudgetEnabled !== false],
  ]
  const capItems = CAP_KEYS.map((key) =>
    h(
      'span',
      {
        key,
        className: 'tg-chip',
        title: `${key}: ${gw.capabilities[key] ? t('gateway.overview.capOn') : t('gateway.overview.capOff')}`,
      },
      h(
        Badge,
        { kind: gw.capabilities[key] ? 'success' : 'muted' },
        `${key} · ${gw.capabilities[key] ? t('gateway.overview.capOn') : t('gateway.overview.capOff')}`,
      ),
    ),
  )

  return h(
    'div',
    null,
    gw.degraded
      ? h(
          'div',
          { className: 'tg-banner', role: 'status' },
          h('span', null, t('gateway.degraded.title', { reason: gw.degradedReason ?? 'UNKNOWN' })),
          retryIn > 0
            ? h('span', null, `· ${t('gateway.degraded.retry', { sec: retryIn })}`)
            : null,
        )
      : null,
    h(WorkflowCard, {
      status,
      cfg,
      sessionsCount: props.sessionsCount,
      defaultSessionIdx: props.defaultSessionIdx,
      onPickSession: props.onPickSession,
      onNavigate,
    }),
    h(
      'div',
      { className: 'tg-grid' },
      h(
        Card,
        {
          title: t('gateway.overview.caps'),
          actions: navButton('config', 'gateway.overview.action.config'),
        },
        h(
          'div',
          { className: 'tg-kv' },
          h(
            'span',
            { className: 'tg-kv-k' },
            t('gateway.overview.version', { version: gw.version, api: gw.apiVersion }),
          ),
        ),
        h(
          'div',
          { className: 'tg-row-actions', style: { margin: '6px 0' } },
          h(
            Badge,
            { key: 'en', kind: gw.enabled ? 'success' : 'muted' },
            gw.enabled ? t('gateway.state.enabled') : t('gateway.state.disabled'),
          ),
          h(
            Badge,
            {
              key: 'mode',
              kind: effectiveMode === 'scope-restrict' ? 'info' : 'warning',
              title:
                effectiveMode !== gw.mode
                  ? t('gateway.mode.fallback', { mode: t(`gateway.mode.${effectiveMode}`) })
                  : undefined,
            },
            effectiveMode !== gw.mode
              ? `${t(`gateway.mode.${gw.mode}`)} → ${t(`gateway.mode.${effectiveMode}`)}`
              : t(`gateway.mode.${gw.mode}`),
          ),
          h(
            Badge,
            { key: 'deg', kind: gw.degraded ? 'danger' : 'success' },
            gw.degraded ? 'degraded' : 'ok',
          ),
          h(
            Badge,
            {
              key: 'policy',
              kind: gw.unmanagedPolicy === 'progressive' ? 'info' : 'muted',
            },
            t(`gateway.policy.${gw.unmanagedPolicy ?? 'pass-through'}`),
          ),
          h(
            Badge,
            { key: 'admission', kind: openAdmission ? 'success' : 'warning' },
            t(`gateway.overview.admission.${admission}`),
          ),
        ),
        h('div', { className: 'tg-chips', style: { marginTop: '8px' } }, capItems),
        h(
          'div',
          { className: 'tg-chips', style: { marginTop: '6px' }, 'data-v123-features': 'true' },
          featureBadges.map(([key, on]) =>
            h(
              Badge,
              { key, kind: on ? 'info' : 'muted' },
              `${t(`gateway.overview.feature.${key}`)} · ${on ? t('gateway.state.enabled') : t('gateway.state.disabled')}`,
            ),
          ),
        ),
      ),
      h(
        Card,
        {
          title: t('gateway.overview.pool'),
          actions: navButton('pool', 'gateway.overview.action.pool'),
        },
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.total')),
          h('span', { className: 'tg-kv-v' }, String(pool.total)),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.available')),
          h('span', { className: 'tg-kv-v' }, String(pool.available)),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.managed')),
          h('span', { className: 'tg-kv-v' }, String(pool.managed)),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.unmanaged')),
          h('span', { className: 'tg-kv-v' }, String(pool.unmanaged)),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.pending')),
          h('span', { className: 'tg-kv-v' }, String(pool.pending)),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.overflow')),
          h('span', { className: 'tg-kv-v' }, String(pool.capacity ?? '∞')),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.plugins')),
          h(
            'span',
            { className: 'tg-kv-v', 'data-pool-plugins': 'true' },
            String(pool.plugins ?? 0),
          ),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.tokens')),
          h('span', { className: 'tg-kv-v' }, String(pool.tokenEstimateTotal)),
        ),
        pool.baseTokenEstimate !== undefined
          ? h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.baseTokens')),
              h(
                'span',
                { className: 'tg-kv-v', 'data-pool-base-tokens': 'true' },
                String(pool.baseTokenEstimate),
              ),
            )
          : null,
        pool.estimatedTokenSaved !== undefined
          ? h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.saved')),
              h(
                'span',
                { className: 'tg-kv-v', 'data-pool-token-saved': 'true' },
                pool.tokenEstimateTotal > 0
                  ? `${String(pool.estimatedTokenSaved)} · ${Math.round(
                      (pool.estimatedTokenSaved / pool.tokenEstimateTotal) * 100,
                    )}%`
                  : '0',
              ),
            )
          : null,
        pool.deferLoading !== undefined
          ? h(
              'div',
              { className: 'tg-kv' },
              h('span', { className: 'tg-kv-k' }, t('gateway.overview.pool.deferLoading')),
              h('span', { className: 'tg-kv-v' }, String(pool.deferLoading)),
            )
          : null,
        h(ProgressBar, {
          value: pool.baseTokenEstimate ?? pool.managed,
          max: Math.max(
            1,
            pool.baseTokenEstimate !== undefined ? pool.tokenEstimateTotal : pool.total,
          ),
          label: t(
            pool.baseTokenEstimate !== undefined
              ? 'gateway.overview.pool.visibleRatio'
              : 'gateway.overview.pool.managed',
          ),
        }),
      ),
      h(
        Card,
        {
          title: t('gateway.overview.workspaces'),
          actions: navButton('workspaces', 'gateway.overview.action.workspaces'),
        },
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.ws.total')),
          h('span', { className: 'tg-kv-v' }, String(ws?.total ?? 0)),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.ws.configured')),
          h('span', { className: 'tg-kv-v' }, String(ws?.configured ?? 0)),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.ws.degraded')),
          h(
            'span',
            { className: 'tg-kv-v' },
            ws?.degraded
              ? h(Badge, { kind: 'danger' }, ws.degraded)
              : t('gateway.overview.ws.normal'),
          ),
        ),
        h(
          'div',
          { className: 'tg-kv' },
          h('span', { className: 'tg-kv-k' }, t('gateway.overview.ws.hostSync')),
          h(
            'span',
            {
              className: 'tg-kv-v',
              'data-ws-host-sync': ws?.hostSupported ? 'supported' : 'unsupported',
            },
            ws?.hostSupported
              ? h(
                  Badge,
                  { kind: 'info' },
                  t('gateway.overview.ws.hostSynced', { count: ws.hostSynced ?? 0 }),
                )
              : h(Badge, { kind: 'muted' }, t('gateway.overview.ws.hostUnsupported')),
          ),
        ),
      ),
      h(BudgetCard, {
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
        poolTokenTotal: pool.tokenEstimateTotal,
        activationSources,
        cfgErr,
        navButton,
        onRetry,
      }),
      h(StabilityCard, { session, navButton }),
    ),
  )
}
