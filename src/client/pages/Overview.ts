/** 总览页：网关状态与能力、池统计、工作空间概况、预算仪表、稳定度。 */
import { h, memo, useE, useR, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, isAborted, errorText } from '../api.js'
import { Badge, Button, Card, ErrorBox, ProgressBar } from '../ui.js'
import type { ConfigEnvelope, GatewayStatus } from '../types.js'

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

function OverviewPageImpl(props: {
  status: GatewayStatus
  refreshKey: number
  onNavigate?: (tab: 'workspaces' | 'pool' | 'session' | 'audit' | 'config') => void
}): ReactElement {
  const { status, refreshKey } = props
  const navButton = (
    tab: 'workspaces' | 'pool' | 'session' | 'audit' | 'config',
    labelKey: string,
  ): ReactElement | undefined =>
    props.onNavigate
      ? h(Button, { variant: 'ghost', onClick: () => props.onNavigate?.(tab) }, t(labelKey))
      : undefined
  const [cfg, setCfg] = useS<ConfigEnvelope | null>(null)
  const [cfgErr, setCfgErr] = useS<string | null>(null)
  const [retryIn, setRetryIn] = useS<number>(0)
  const [localKey, setLocalKey] = useS(0)
  const cfgSigRef = useR('')

  useE(() => {
    const ctrl = new AbortController()
    apiGet<ConfigEnvelope>(API.config, { signal: ctrl.signal })
      .then((env) => {
        const sig = JSON.stringify(env)
        if (sig !== cfgSigRef.current) {
          cfgSigRef.current = sig
          setCfg(env)
        }
        setCfgErr(null)
      })
      .catch((err) => {
        if (!isAborted(err)) setCfgErr(errorText(err).code)
      })
    return () => ctrl.abort()
  }, [refreshKey, localKey])

  useE(() => {
    const ms = status.gateway.degradedRetryInMs
    if (!ms || ms <= 0) {
      setRetryIn(0)
      return
    }
    setRetryIn(Math.ceil(ms / 1000))
    const timer = setInterval(() => setRetryIn((s) => (s > 0 ? s - 1 : 0)), 1000)
    return () => clearInterval(timer)
  }, [status.gateway.degradedRetryInMs, status.gateway.degraded])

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
          h(
            'span',
            {
              className: 'tg-kv-v',
              title:
                pool.overflowNames && pool.overflowNames.length > 0
                  ? pool.overflowNames.join(', ')
                  : undefined,
            },
            String(pool.overflow),
          ),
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
      h(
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
                        max: Math.max(1, pool.tokenEstimateTotal, tokenUsed),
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
              h(
                Button,
                { variant: 'default', onClick: () => setLocalKey((k) => k + 1) },
                t('gateway.config.retry'),
              ),
            )
          : null,
      ),
      h(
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
      ),
    ),
  )
}

export const OverviewPage = memo(OverviewPageImpl)
