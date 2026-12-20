import { cmpStr } from './text.js'

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * 规范化序列化（03 §6.1 / 12 A7）：
 * - 对象键按 UTF-16 排序；过滤原型污染键
 * - `-0`→`0`，NaN/Infinity→`null`；函数/Symbol/undefined 省略（数组内记 null）
 * - 最大深度 32（超出 `"<depth>"`）；环引用 `"<cycle>"`（路径栈语义）
 */
export function canonicalize(value: unknown): string {
  const seen = new WeakSet<object>()
  const walk = (v: unknown, depth: number): string | undefined => {
    if (depth > 32) return '"<depth>"'
    if (v === null) return 'null'
    const ty = typeof v
    if (ty === 'string') return JSON.stringify(v)
    if (ty === 'boolean') return v ? 'true' : 'false'
    if (ty === 'number')
      return Number.isFinite(v as number) ? JSON.stringify((v as number) === 0 ? 0 : v) : 'null'
    if (ty === 'bigint') return JSON.stringify((v as bigint).toString())
    if (ty === 'undefined' || ty === 'function' || ty === 'symbol') return undefined
    if (seen.has(v as object)) return '"<cycle>"'
    seen.add(v as object)
    try {
      if (Array.isArray(v)) {
        return `[${v.map((x) => walk(x, depth + 1) ?? 'null').join(',')}]`
      }
      const obj = v as Record<string, unknown>
      const keys = Object.keys(obj)
        .filter((k) => !FORBIDDEN.has(k))
        .sort(cmpStr)
      const parts: string[] = []
      for (const k of keys) {
        const s = walk(obj[k], depth + 1)
        if (s !== undefined) parts.push(`${JSON.stringify(k)}:${s}`)
      }
      return `{${parts.join(',')}}`
    } finally {
      seen.delete(v as object)
    }
  }
  return walk(value, 0) ?? 'undefined'
}

/** 若序列化异常则返回占位串，不中断决策（C-05）。 */
export function safeCanonicalize(value: unknown): { text: string; partial: boolean } {
  try {
    return { text: canonicalize(value), partial: false }
  } catch {
    return { text: '"<unserializable>"', partial: true }
  }
}
