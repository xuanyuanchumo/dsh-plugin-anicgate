/**
 * v1.27：统一自由文本脱敏（日志、审计 detail 与错误摘要共用）。
 * 目标：去除控制字符、替换绝对文件路径与常见凭据片段、限制最大长度。
 * 不追求语法级精确，只做保守的模式化脱敏；键名白名单仍由各调用方负责。
 */
const WIN_DRIVE_RE = /[A-Za-z]:[\\/][^\s"'`;,)\]}]+/g
const UNC_RE = /\\\\[^\s"'`;,)\]}]+/g
const POSIX_PATH_RE = /(?<![\w:])\/(?:[\w.@+-]+\/)+[\w.@+-]+/g
const SECRET_KV_RE =
  /(\b(?:token|secret|password|passwd|api[_-]?key|authorization|cookie)\b\s*[:=]\s*)\S+/gi
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi

function stripControlChars(text: string): string {
  let out = ''
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    out += code < 0x20 || code === 0x7f ? ' ' : ch
  }
  return out
}

export function redactText(input: unknown, maxLen = 160): string {
  let s: string
  if (input instanceof Error) {
    s = `${input.name}: ${input.message}`
  } else if (typeof input === 'string') {
    s = input
  } else if (typeof input === 'number' || typeof input === 'boolean' || typeof input === 'bigint') {
    s = String(input)
  } else if (typeof input === 'object' && input !== null) {
    try {
      s = JSON.stringify(input)
    } catch {
      s = 'unserializable'
    }
  } else {
    s = ''
  }
  s = stripControlChars(s)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(BEARER_RE, 'Bearer <redacted>')
    .replace(SECRET_KV_RE, '$1<redacted>')
    .replace(WIN_DRIVE_RE, '<path>')
    .replace(UNC_RE, '<path>')
    .replace(POSIX_PATH_RE, '<path>')
  const cap = Math.max(16, Math.floor(maxLen))
  return s.length > cap ? s.slice(0, cap) : s
}

/** 仅保留键名安全的短字符串（日志字段/事件名用）。 */
export function safeToken(input: string, maxLen = 64): string {
  const cleaned = input.replace(/[^A-Za-z0-9_.:-]+/g, '_')
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned
}
