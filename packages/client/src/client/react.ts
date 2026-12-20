/**
 * React 运行时适配：不 import 'react'（由宿主 ModuleLoader factory 以参数注入），
 * 只使用 React 19 运行时（宿主经 require('react') 注入，不打包；createElement / hooks / Fragment）。
 */
import type * as ReactNS from 'react'
import type {
  CSSProperties,
  DependencyList,
  Dispatch,
  ReactElement,
  ReactNode,
  SetStateAction,
} from 'react'

export type ReactLike = typeof ReactNS
export type { CSSProperties, ReactElement, ReactNode }

let lib: ReactLike | null = null

export function initReact(React: ReactLike): void {
  lib = React
}

export function RL(): ReactLike {
  if (!lib) throw new Error('dsh-tool-gateway-client: React runtime is not initialized')
  return lib
}

/** 创建元素（等价 JSX.createElement；props 用宽松 Record 便于无 JSX 编写）。 */
export function h(
  type: unknown,
  props?: Record<string, unknown> | null,
  ...children: unknown[]
): ReactElement {
  const create = RL().createElement as (t: unknown, p: unknown, ...c: unknown[]) => ReactElement
  return create(type, props ?? null, ...children)
}

export function frag(children: unknown[], key?: string): ReactElement {
  const create = RL().createElement as (t: unknown, p: unknown, ...c: unknown[]) => ReactElement
  return create(RL().Fragment, key !== undefined ? { key } : null, ...children)
}

export function useS<T>(initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  return RL().useState<T>(initial as T | (() => T))
}

export function useE(effect: () => void | (() => void), deps?: readonly unknown[]): void {
  RL().useEffect(effect, deps as DependencyList | undefined)
}

export function useM<T>(factory: () => T, deps: readonly unknown[]): T {
  return RL().useMemo<T>(factory, deps as DependencyList)
}

export function useC<T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]): T {
  return RL().useCallback(fn as never, deps as DependencyList) as T
}

export function useR<T>(initial: T): { current: T } {
  return RL().useRef<T>(initial)
}

export function useId(prefix = 'tg'): string {
  const id = RL().useId()
  return `${prefix}-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`
}

export type Style = CSSProperties
