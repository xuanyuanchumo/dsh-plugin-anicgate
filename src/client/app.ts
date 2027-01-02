/** 面板外壳：顶部状态条（启用/模式/降级/会话选择器/刷新）、七标签页、2s 轮询与退避、Toast。 */
import { h, useC, useE, useR, useS, type ReactElement } from './react.js'
import { subscribeLocaleChange, t } from './i18n/dict.js'
import { API, apiGet, errorText, isAborted } from './api.js'
import {
  Badge,
  Button,
  ErrorBox,
  ExternalLinkIcon,
  GithubIcon,
  Skeleton,
  ToastHost,
  type ToastMessage,
} from './ui.js'
import { OverviewPage } from './pages/Overview.js'
import { WorkspacesPage } from './pages/Workspaces.js'
import { PoolPage } from './pages/Pool.js'
import { SessionPage } from './pages/Session.js'
import { AuditPage } from './pages/Audit.js'
import { DiagnosticsPage } from './pages/Diagnostics.js'
import { ConfigPage } from './pages/Config.js'
import type { GatewayStatus } from './types.js'

type TabId = 'overview' | 'workspaces' | 'pool' | 'session' | 'audit' | 'diagnostics' | 'config'
const TABS: TabId[] = [
  'overview',
  'workspaces',
  'pool',
  'session',
  'audit',
  'diagnostics',
  'config',
]
const GITHUB_REPO_URL = 'https://github.com/xuanyuanchumo/dsh-plugin-anicgate'
/** 页面数据静默同步周期（手动刷新仍立即生效）；状态条保持 2s 轮询。 */
const PAGE_SYNC_MS = 15_000

export function App(props: { preferredRef?: string | null } = {}): ReactElement {
  const preferredRef = props?.preferredRef ?? ''
  const [status, setStatus] = useS<GatewayStatus | null>(null)
  const [error, setError] = useS<string | null>(null)
  const [failCount, setFailCount] = useS(0)
  const [tick, setTick] = useS(0)
  const [reloadKey, setReloadKey] = useS(0)
  const [tab, setTab] = useS<TabId>('overview')
  const [auditSeed, setAuditSeed] = useS<{ tool?: string; nonce: number }>({ nonce: 0 })
  const [sessionIdx, setSessionIdx] = useS('')
  const [toast, setToast] = useS<ToastMessage | null>(null)
  const [refreshing, setRefreshing] = useS(false)
  const [retryIn, setRetryIn] = useS(0)
  const [, setLocaleTick] = useS(0)
  useE(() => subscribeLocaleChange(() => setLocaleTick((n) => n + 1)), [])
  const failRef = useR(0)
  const toastSeq = useR(0)
  const toastTimer = useR<ReturnType<typeof setTimeout> | null>(null)
  const lastManual = useR(0)
  const statusSigRef = useR('')

  const notify = useC((kind: ToastMessage['kind'], text: string): void => {
    toastSeq.current += 1
    const id = toastSeq.current
    setToast({ id, kind, text })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    if (kind === 'success') {
      toastTimer.current = setTimeout(() => {
        setToast((prev) => (prev && prev.id === id ? null : prev))
      }, 3000)
    }
  }, [])

  useE(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    },
    [],
  )

  // 2s 轮询：hidden 暂停；连续失败 3 次指数退避至 30s
  useE(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const ctrl = new AbortController()
    const clear = (): void => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }
    const schedule = (ms: number): void => {
      if (cancelled) return
      clear()
      timer = setTimeout(run, ms)
    }
    const run = (): void => {
      if (cancelled) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const query = sessionIdx !== '' ? `?session=${encodeURIComponent(sessionIdx)}` : ''
      // v1.18：后台轮询保持静默（不切换刷新按钮 busy 态/文案），避免头部每 2s 闪烁。
      apiGet<GatewayStatus>(`${API.status}${query}`, { signal: ctrl.signal })
        .then((st) => {
          if (cancelled) return
          let sig = ''
          try {
            sig = JSON.stringify(st)
          } catch {
            sig = ''
          }
          // 状态未变化时不替换对象，避免整棵面板无意义重渲染。
          if (sig === '' || sig !== statusSigRef.current) {
            statusSigRef.current = sig
            setStatus(st)
          }
          setError(null)
          failRef.current = 0
          setFailCount(0)
          schedule(2000)
        })
        .catch((err) => {
          if (cancelled || isAborted(err)) return
          const code = errorText(err).code
          if (code === 'GW-E-504' && sessionIdx !== '') {
            setSessionIdx('')
            return
          }
          setError(code)
          failRef.current += 1
          const fails = failRef.current
          setFailCount(fails)
          const delay = fails >= 3 ? Math.min(30000, 2000 * Math.pow(2, fails - 3)) : 2000
          schedule(delay)
        })
        .finally(() => {
          if (!cancelled) setRefreshing(false)
        })
    }
    const onVisibility = (): void => {
      if (typeof document === 'undefined') return
      if (document.visibilityState === 'visible') {
        clear()
        run()
        // 回到前台时静默同步一次页面数据（各页面内部做内容去重，不产生闪烁）。
        setTick((v) => v + 1)
      } else {
        clear()
      }
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    run()
    return () => {
      cancelled = true
      clear()
      ctrl.abort()
      if (typeof document !== 'undefined')
        document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [sessionIdx, reloadKey])

  // v1.18：页面数据低频静默同步；避免 2s 全页面重拉 + 表单整树重渲染造成闪烁。
  useE(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      setTick((v) => v + 1)
    }, PAGE_SYNC_MS)
    return () => clearInterval(timer)
  }, [])

  // v1.40：宿主当前会话定位（按不透明 sessionRef 匹配 runtime sN），未匹配时回退“全部会话”。
  useE(() => {
    if (preferredRef === '' || sessionIdx !== '' || !status) return
    const hit = status.sessions.find((s) => s.sessionRef === preferredRef)
    if (hit) {
      setSessionIdx(hit.index)
      setTick((v) => v + 1)
    }
  }, [preferredRef, status, sessionIdx])

  // 降级重试倒计时（每秒本地递减，不额外轮询）
  useE(() => {
    const ms = status?.gateway.degradedRetryInMs ?? 0
    if (ms <= 0) {
      setRetryIn(0)
      return
    }
    setRetryIn(Math.ceil(ms / 1000))
    const timer = setInterval(() => setRetryIn((s) => (s > 0 ? s - 1 : 0)), 1000)
    return () => clearInterval(timer)
  }, [status?.gateway.degradedRetryInMs, status?.gateway.degraded])

  const manualRefresh = (): void => {
    const now = Date.now()
    if (now - lastManual.current < 500) return
    lastManual.current = now
    setRefreshing(true)
    setReloadKey((k) => k + 1)
    setTick((v) => v + 1)
  }

  const goTab = useC(
    (id: TabId): void => {
      if (id === tab) return
      if (id === 'audit') setAuditSeed((prev) => ({ tool: undefined, nonce: prev.nonce + 1 }))
      setTab(id)
    },
    [tab],
  )

  const openAudit = useC((tool?: string): void => {
    setAuditSeed((prev) => ({ tool, nonce: prev.nonce + 1 }))
    setTab('audit')
  }, [])

  const goOverview = useC(
    (next: 'workspaces' | 'pool' | 'session' | 'audit' | 'diagnostics' | 'config') => goTab(next),
    [goTab],
  )
  const goSession = useC((next: 'pool' | 'workspaces' | 'audit') => goTab(next), [goTab])
  const goFromWorkspaces = useC((next: 'pool' | 'session' | 'workspaces') => goTab(next), [goTab])
  const goPool = useC(() => goTab('pool'), [goTab])
  const goWorkspaces = useC(() => goTab('workspaces'), [goTab])
  const onSessionChange = useC((next: string): void => {
    setSessionIdx(next)
    setTick((v) => v + 1)
  }, [])

  const onTabKeyDown = (ev: { key: string; preventDefault: () => void }, current: TabId): void => {
    const idx = TABS.indexOf(current)
    let next = -1
    if (ev.key === 'ArrowRight') next = (idx + 1) % TABS.length
    else if (ev.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length
    else if (ev.key === 'Home') next = 0
    else if (ev.key === 'End') next = TABS.length - 1
    if (next < 0) return
    ev.preventDefault()
    const id = TABS[next] as TabId
    goTab(id)
    const el = typeof document !== 'undefined' ? document.getElementById(`tg-tab-${id}`) : null
    if (el) el.focus()
  }

  const gw = status?.gateway
  const ghVersion = gw?.version ?? ''
  const lost = failCount >= 3
  const effectiveMode = gw?.effectiveMode ?? gw?.mode
  const liveRef = useR<{ sig: string; text: string }>({ sig: '', text: '' })
  if (gw) {
    const liveSig = `${gw.version}|${gw.enabled}|${gw.mode}|${effectiveMode ?? ''}|${gw.degraded}|${gw.degradedReason ?? ''}|${lost}|${status?.sessions.length ?? 0}|${status?.session?.activeSet?.length ?? 0}|${error ?? ''}`
    if (liveSig !== liveRef.current.sig) {
      liveRef.current.sig = liveSig
      let text: string
      if (lost) text = t('gateway.conn.lost')
      else if (gw.degraded)
        text = t('gateway.degraded.title', { reason: gw.degradedReason ?? 'UNKNOWN' })
      else if (error) text = t('gateway.error.code', { code: error })
      else
        text = t('gateway.a11y.status', {
          version: gw.version,
          sessions: status?.sessions.length ?? 0,
          active: status?.session?.activeSet?.length ?? 0,
        })
      liveRef.current.text = text
    }
  }

  const defaultSessionIdx = status?.sessions[0]?.index ?? ''
  const pickDefaultSession = useC((): void => {
    if (defaultSessionIdx !== '') {
      setSessionIdx(defaultSessionIdx)
      setTick((v) => v + 1)
    }
  }, [defaultSessionIdx])
  let content: unknown
  if (!status) {
    content = error
      ? h(ErrorBox, { code: error, onRetry: manualRefresh })
      : h(Skeleton, { cards: 4 })
  } else if (tab === 'overview')
    content = h(OverviewPage, {
      status,
      refreshKey: tick,
      sessionsCount: status.sessions.length,
      defaultSessionIdx,
      onPickSession: defaultSessionIdx !== '' ? pickDefaultSession : undefined,
      onNavigate: goOverview,
    })
  else if (tab === 'workspaces')
    content = h(WorkspacesPage, {
      refreshKey: tick,
      status,
      notify,
      onNavigate: goFromWorkspaces,
    })
  else if (tab === 'pool')
    content = h(PoolPage, {
      refreshKey: tick,
      sessionIdx,
      defaultSessionIdx,
      onPickSession: defaultSessionIdx !== '' ? pickDefaultSession : undefined,
      onOpenAudit: openAudit,
      onOpenWorkspaces: goWorkspaces,
      notify,
    })
  else if (tab === 'session')
    content = h(SessionPage, {
      status,
      refreshKey: tick,
      notify,
      sessionsCount: status.sessions.length,
      defaultSessionIdx,
      onPickSession: defaultSessionIdx !== '' ? pickDefaultSession : undefined,
      onNavigate: goSession,
    })
  else if (tab === 'audit')
    content = h(AuditPage, {
      key: `audit-${auditSeed.nonce}`,
      refreshKey: tick,
      initialTool: auditSeed.tool,
      onOpenPool: goPool,
      notify,
    })
  else if (tab === 'diagnostics')
    content = h(DiagnosticsPage, {
      refreshKey: tick,
    })
  else content = h(ConfigPage, { refreshKey: tick, notify })

  return h(
    'div',
    { className: 'tg-root' },
    h(
      'header',
      { className: 'tg-header' },
      h('h2', { className: 'tg-title' }, t('app.title')),
      h('span', { className: 'tg-subtitle' }, t('app.subtitle')),
      gw
        ? h(
            Badge,
            { kind: gw.enabled ? 'success' : 'muted' },
            gw.enabled ? t('gateway.state.enabled') : t('gateway.state.disabled'),
          )
        : null,
      gw
        ? h(
            Badge,
            {
              kind: effectiveMode === 'scope-restrict' ? 'info' : 'warning',
              title:
                effectiveMode && effectiveMode !== gw.mode
                  ? t('gateway.mode.fallback', { mode: t(`gateway.mode.${effectiveMode}`) })
                  : undefined,
            },
            effectiveMode && effectiveMode !== gw.mode
              ? `${t(`gateway.mode.${gw.mode}`)} → ${t(`gateway.mode.${effectiveMode}`)}`
              : t(`gateway.mode.${gw.mode}`),
          )
        : null,
      h('span', { className: 'tg-spacer' }),
      h(
        'label',
        { className: 'tg-muted', htmlFor: 'tg-session-select' },
        `${t('gateway.session.label')} `,
      ),
      h(
        'select',
        {
          id: 'tg-session-select',
          className: 'tg-select',
          value: sessionIdx,
          onChange: (ev: { target: { value: string } }) => onSessionChange(ev.target.value),
        },
        h('option', { value: '' }, t('gateway.session.all')),
        (status?.sessions ?? []).map((s) =>
          h(
            'option',
            { key: s.index, value: s.index },
            t('gateway.session.option', { idx: s.index, steps: s.steps, active: s.activeCount }),
          ),
        ),
        sessionIdx !== '' && !(status?.sessions ?? []).some((s) => s.index === sessionIdx)
          ? h('option', { value: sessionIdx }, sessionIdx)
          : null,
      ),
      h(
        Button,
        { key: 'refresh', variant: 'default', disabled: refreshing, onClick: manualRefresh },
        refreshing ? '…' : t('gateway.nav.refresh'),
      ),
      h(
        'a',
        {
          key: 'github',
          className: 'tg-github-card',
          href: GITHUB_REPO_URL,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: t('gateway.github.title'),
          'aria-label':
            ghVersion !== ''
              ? t('gateway.github.ariaVersion', { version: ghVersion })
              : t('gateway.github.aria'),
          'data-github-card': 'true',
          'data-github-version': ghVersion,
        },
        h(
          'span',
          { className: 'tg-github-card__icon', 'aria-hidden': 'true' },
          h(GithubIcon, { size: 18 }),
        ),
        h(
          'span',
          { className: 'tg-github-card__text' },
          h('span', { className: 'tg-github-card__label' }, t('gateway.github.label')),
          h('span', { className: 'tg-github-card__repo' }, t('gateway.github.repo')),
        ),
        ghVersion !== ''
          ? h('span', { className: 'tg-github-card__version' }, `v${ghVersion}`)
          : null,
        h(
          'span',
          { className: 'tg-github-card__arrow', 'aria-hidden': 'true' },
          h(ExternalLinkIcon, { size: 13 }),
        ),
      ),
    ),
    status?.gateway.degraded
      ? h(
          'div',
          { className: 'tg-banner', role: 'status' },
          h(
            'span',
            null,
            t('gateway.degraded.title', { reason: status.gateway.degradedReason ?? 'UNKNOWN' }),
          ),
          retryIn > 0
            ? h('span', null, `· ${t('gateway.degraded.retry', { sec: retryIn })}`)
            : null,
        )
      : null,
    lost
      ? h(
          'div',
          { className: 'tg-banner tg-banner--danger', role: 'status' },
          t('gateway.conn.lost'),
        )
      : error && status
        ? h(
            'div',
            { className: 'tg-banner tg-banner--danger', role: 'status' },
            t('gateway.error.code', { code: error }),
          )
        : null,
    h(
      'div',
      { className: 'tg-tabs', role: 'tablist', 'aria-label': t('app.title') },
      TABS.map((id) =>
        h(
          'button',
          {
            key: id,
            id: `tg-tab-${id}`,
            type: 'button',
            role: 'tab',
            className: 'tg-tab',
            'aria-selected': tab === id ? 'true' : 'false',
            'aria-controls': `tg-panel-${id}`,
            tabIndex: tab === id ? 0 : -1,
            onClick: () => goTab(id),
            onKeyDown: (ev: { key: string; preventDefault: () => void }) => onTabKeyDown(ev, id),
          },
          t(`gateway.tab.${id}`),
        ),
      ),
    ),
    h(
      'div',
      { id: `tg-panel-${tab}`, role: 'tabpanel', 'aria-labelledby': `tg-tab-${tab}`, tabIndex: 0 },
      content as never,
    ),
    h(
      'div',
      { className: 'tg-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
      liveRef.current.text,
    ),
    h(ToastHost, { toast, onClose: () => setToast(null) }),
  )
}
