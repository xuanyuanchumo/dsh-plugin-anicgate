/** 文本归一化与词项命中（策略打分与动态元数据推断共用的无依赖工具）。 */
export function normalizeText(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

const ASCII_TERM_RE = /^[a-z0-9_.-]+$/

export function termHit(text: string, term: string): boolean {
  if (!term) return false
  if (ASCII_TERM_RE.test(term)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z0-9_])${escaped}([^a-z0-9_]|$)`, 'i').test(text)
  }
  return text.includes(term)
}
