/**
 * v1.38：宿主会话的不透明稳定引用。
 * 仅用于把宿主 sessionId 映射为可跨重启/重排/运行时索引变化的短引用（sr_<16hex>）；
 * 原始 sessionId 不进入 HTTP 响应、审计、日志或持久化档案。
 */
import { sha256Hex } from './sha256.js'

const DOMAIN = 'dsh-plugin-anicgate:session:v1:'
const REF_RE = /^sr_[0-9a-f]{16}$/

/** 将宿主 sessionId 归一化为稳定不透明 sessionRef；空/非法输入返回 null。 */
export function sessionRefOf(sessionId: string | null | undefined): string | null {
  if (typeof sessionId !== 'string') return null
  const s = sessionId.trim()
  if (s.length === 0 || s.length > 512) return null
  return `sr_${sha256Hex(`${DOMAIN}${s}`).slice(0, 16)}`
}

/** 严格校验 sessionRef 形状（不接受原始 sessionId）。 */
export function isSessionRef(value: unknown): value is string {
  return typeof value === 'string' && REF_RE.test(value)
}
