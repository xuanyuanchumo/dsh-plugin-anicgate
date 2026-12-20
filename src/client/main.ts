/**
 * 浏览器面板入口：`createClient(React)` 由宿主 ModuleLoader factory 调用。
 * 仅使用宿主 slots（sidebar.panellist / main）与可选 locale 服务；任何注册失败只丢 UI，不影响网关。
 */
import type * as ReactNS from 'react'
import { h, initReact, type ReactElement } from './react.js'
import { MESSAGES, normalizeLocale, setHostTranslator, setLocale, t } from './i18n/dict.js'
import { App } from './app.js'
import { GatewayIcon, ensureStyles } from './ui.js'

const NAMESPACE = 'dsh.tool-gateway'
const PANEL_ID = 'tool-gateway'

interface HostLocaleFace {
  register?(ns: string, dicts: Record<string, Record<string, string>>): () => void
  bind?(ns: string): (key: string, vars?: Record<string, string | number>) => string
  getSnapshot?(): { active?: string }
  subscribe?(fn: () => void): () => void
}

interface SlotsFace {
  inject?(slot: string, callback: () => void): (() => void) | void
  register?(
    options: Record<string, unknown>,
    render: (props: Record<string, unknown>) => unknown,
  ): () => void
}

/** 模块级稳定图标组件：避免每次插件激活生成新的组件类型导致 React 重挂载。 */
function GatewayPanellistIcon(props: Record<string, unknown>): ReactElement {
  const size = typeof props?.size === 'number' ? props.size : 18
  return h(
    'span',
    {
      style: {
        width: size,
        height: size,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      },
    },
    h(GatewayIcon, { size: Math.max(12, size - 2) }),
  )
}

/** 模块级稳定主面板组件：Slot 注册物保持同一组件身份。 */
function GatewayMainPanel(): ReactElement {
  return h(App)
}

interface ClientContext {
  effect?: (factory: () => (() => void) | void, label?: string) => unknown
  slots?: SlotsFace
  locale?: HostLocaleFace
  [key: string]: unknown
}

function applyLocale(ctx: ClientContext, disposers: Array<() => void>): void {
  const locale = ctx.locale
  if (!locale?.bind || !locale.getSnapshot) return
  let disposeDict: (() => void) | undefined
  try {
    disposeDict = locale.register?.(NAMESPACE, { zh: MESSAGES.zh, en: MESSAGES.en })
  } catch {
    // 热重载可能已注册同命名空间：仍可 bind
  }
  try {
    const bound = locale.bind(NAMESPACE)
    setHostTranslator(bound)
  } catch {
    setHostTranslator(null)
  }
  const sync = (): void => {
    try {
      setLocale(normalizeLocale(locale.getSnapshot?.()?.active))
    } catch {
      setLocale('zh')
    }
  }
  sync()
  if (locale.subscribe) {
    try {
      const off = locale.subscribe(sync)
      if (typeof off === 'function') disposers.push(off)
    } catch {
      // ignore
    }
  }
  if (typeof disposeDict === 'function') disposers.push(disposeDict)
}

export function createClient(React: typeof ReactNS): {
  inject: string[]
  apply: (ctx: unknown) => () => void
} {
  initReact(React)

  function apply(rawCtx: unknown): () => void {
    const ctx = (typeof rawCtx === 'object' && rawCtx !== null ? rawCtx : {}) as ClientContext
    const disposers: Array<() => void> = []
    let disposeStyles: (() => void) | undefined

    try {
      applyLocale(ctx, disposers)
    } catch {
      setHostTranslator(null)
      setLocale('zh')
    }

    const mountStyles = (): void => {
      if (disposeStyles) return
      disposeStyles = ensureStyles()
    }
    const releaseStyles = (): void => {
      const dispose = disposeStyles
      disposeStyles = undefined
      if (dispose) dispose()
    }
    if (typeof ctx.effect === 'function') {
      try {
        ctx.effect(() => {
          mountStyles()
          return releaseStyles
        }, 'dsh-plugin-anicgate: styles')
      } catch {
        mountStyles()
      }
    } else {
      mountStyles()
    }

    const slots = ctx.slots
    try {
      if (slots && typeof slots.register === 'function') {
        const sidebar = slots.inject?.('sidebar.panellist', () => {
          try {
            const dispose = slots.register?.(
              { name: 'sidebar.panellist', id: PANEL_ID, label: () => t('app.title'), order: 64 },
              GatewayPanellistIcon,
            )
            if (typeof dispose === 'function') disposers.push(dispose)
          } catch {
            // 注册失败只丢 UI
          }
        })
        if (typeof sidebar === 'function') disposers.push(sidebar)
        const main = slots.inject?.('main', () => {
          try {
            const dispose = slots.register?.({ name: 'main', key: PANEL_ID }, GatewayMainPanel)
            if (typeof dispose === 'function') disposers.push(dispose)
          } catch {
            // 注册失败只丢 UI
          }
        })
        if (typeof main === 'function') disposers.push(main)
      }
    } catch {
      // 宿主 slots 形状不同：静默跳过 UI
    }

    return () => {
      for (const dispose of disposers.reverse()) {
        try {
          dispose()
        } catch {
          // ignore
        }
      }
      disposers.length = 0
      try {
        releaseStyles()
      } catch {
        // ignore
      }
      setHostTranslator(null)
    }
  }

  return { inject: ['slots', 'layout', 'locale'], apply }
}
