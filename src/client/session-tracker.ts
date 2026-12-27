/**
 * v1.40：最近主会话跟踪（模块级内存状态，不落任何存储）。
 * 会话栏入口在当前会话挂载时上报；主面板切回网关后仍可定位最近会话的最小工具集。
 * 只保存不透明 sessionRef，不保存原始 sessionId/标题/路径。
 */
import { sessionRefOf } from '../shared/session-ref.js'

let lastRef: string | null = null
const listeners = new Set<() => void>()

export function rememberMainSession(sessionId: string | null | undefined): void {
  const ref = sessionRefOf(sessionId)
  if (!ref) return
  if (ref === lastRef) return
  lastRef = ref
  for (const fn of Array.from(listeners)) {
    try {
      fn()
    } catch {
      // 单个订阅方异常不影响其他订阅方
    }
  }
}

export function getLastMainSessionRef(): string | null {
  return lastRef
}

export function subscribeMainSession(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
