/** 总览页：拉取配置与降级重试倒计时，渲染交 OverviewView。 */
import { h, memo, useE, useR, useS, type ReactElement } from '../react.js'
import { API, apiGet, isAborted, errorText } from '../api.js'
import type { ConfigEnvelope, GatewayStatus } from '../types.js'
import { OverviewView } from './overview/view.js'

function OverviewPageImpl(props: {
  status: GatewayStatus
  refreshKey: number
  sessionsCount?: number
  defaultSessionIdx?: string
  onPickSession?: () => void
  onNavigate?: (tab: 'workspaces' | 'pool' | 'session' | 'audit' | 'diagnostics' | 'config') => void
}): ReactElement {
  const { status, refreshKey } = props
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

  return h(OverviewView, {
    status,
    cfg,
    cfgErr,
    retryIn,
    sessionsCount: props.sessionsCount,
    defaultSessionIdx: props.defaultSessionIdx,
    onPickSession: props.onPickSession,
    onNavigate: props.onNavigate,
    onRetry: () => setLocalKey((k) => k + 1),
  })
}

export const OverviewPage = memo(OverviewPageImpl)
