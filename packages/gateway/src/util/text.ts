/** UTF-16 code unit 比较（禁用 localeCompare，保证跨 locale 确定性）。 */
export function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function dedupe<T>(items: readonly T[]): T[] {
  const seen = new Set<T>()
  const out: T[] = []
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item)
      out.push(item)
    }
  }
  return out
}

export function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function sameStringSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

export function diffSet(
  prev: readonly string[] | null,
  next: readonly string[],
): { added: string[]; removed: string[] } {
  const prevSet = new Set(prev ?? [])
  const nextSet = new Set(next)
  const added: string[] = []
  const removed: string[] = []
  for (const n of next) if (!prevSet.has(n)) added.push(n)
  for (const n of prevSet) if (!nextSet.has(n)) removed.push(n)
  return { added, removed }
}
