/**
 * v1.20：工具输出 JSON 预算器——保证 render 文本始终是合法 JSON 且不超过字符上限。
 * 对 { items: [...] } 结构按二分裁剪条目并标记 truncated/rendered；其他结构退化为最小错误信封。
 */
export function renderJsonBounded(value: unknown, maxChars = 4000): string {
  let raw: string
  try {
    raw = JSON.stringify(value ?? null)
  } catch {
    return JSON.stringify({ ok: false, error: { code: 'SERIALIZE_FAILED' } })
  }
  if (raw.length <= maxChars) return raw
  const obj =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  if (obj && Array.isArray(obj.items)) {
    const items = obj.items as unknown[]
    let lo = 0
    let hi = items.length
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      const trial = JSON.stringify({
        ...obj,
        items: items.slice(0, mid),
        truncated: true,
        rendered: mid,
      })
      if (trial.length <= maxChars) lo = mid
      else hi = mid - 1
    }
    const trimmed = JSON.stringify({
      ...obj,
      items: items.slice(0, lo),
      truncated: true,
      rendered: lo,
    })
    if (trimmed.length <= maxChars) return trimmed
  }
  return JSON.stringify({
    ok: obj?.ok === true,
    action: typeof obj?.action === 'string' ? obj.action : 'unknown',
    ...(typeof obj?.total === 'number' ? { total: obj.total } : {}),
    truncated: true,
    error: {
      code: 'OUTPUT_TRUNCATED',
      message: 'Result exceeded output budget; use a narrower query or smaller limit.',
    },
  })
}
