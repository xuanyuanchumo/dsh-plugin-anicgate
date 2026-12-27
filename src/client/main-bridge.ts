/**
 * v1.40：主面板与宿主标准 props 的薄桥接。
 * 通过 useSessions 读取当前主会话（mainView retain），只向跟踪器写入不透明 sessionRef。
 */
import { h, useE, useS, type ReactElement } from './react.js'
import { App } from './app.js'
import {
  getLastMainSessionRef,
  rememberMainSession,
  subscribeMainSession,
} from './session-tracker.js'

function useLastRef(): string | null {
  const [ref, setRef] = useS<string | null>(getLastMainSessionRef)
  useE(() => {
    setRef(getLastMainSessionRef())
    return subscribeMainSession(() => setRef(getLastMainSessionRef()))
  }, [])
  return ref
}

function selectCurrentMainSessionId(state: unknown): string {
  try {
    const s = state as {
      ids?: unknown
      byId?: Record<string, { retainedBy?: Record<string, number> } | undefined>
    } | null
    const ids = Array.isArray(s?.ids) ? s?.ids : []
    for (const raw of ids) {
      const id = String(raw)
      const count = s?.byId?.[id]?.retainedBy?.mainView ?? 0
      if (count > 0) return id
    }
  } catch {
    // 宿主快照形状变化时静默回退
  }
  return ''
}

function LiveMain(props: Record<string, unknown>): ReactElement {
  const useSessions = props.useSessions as (selector: (state: unknown) => string) => string
  const mainId = useSessions(selectCurrentMainSessionId)
  useE(() => {
    if (mainId) rememberMainSession(mainId)
  }, [mainId])
  const ref = useLastRef()
  return h(App, { preferredRef: ref })
}

function PlainMain(): ReactElement {
  const ref = useLastRef()
  return h(App, { preferredRef: ref })
}

export function GatewayMainPanel(props?: Record<string, unknown> | null): ReactElement {
  const p = props ?? {}
  if (typeof p.useSessions === 'function') return h(LiveMain, p)
  return h(PlainMain)
}
