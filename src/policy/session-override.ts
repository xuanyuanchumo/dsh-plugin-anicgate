/** v1.39：会话级最小工具集覆盖纯函数（decideStep 与求解器共享同一优先级语义）。 */
import type { PoolSnapshot } from '../model/types.js'

export interface SessionOverrideInfo {
  removed: ReadonlySet<string>
  added: readonly string[]
}

export interface OverrideEnv {
  pool: PoolSnapshot
  universe: ReadonlySet<string> | null
  denied: ReadonlySet<string>
  allowed: ReadonlySet<string> | null
  internal: ReadonlySet<string>
}

export function sessionOverrideInfo(
  override:
    | { mode: 'inherit' | 'custom'; added: readonly string[]; removed: readonly string[] }
    | null
    | undefined,
  internal: ReadonlySet<string>,
): SessionOverrideInfo | null {
  if (!override || override.mode !== 'custom') return null
  if (override.added.length === 0 && override.removed.length === 0) return null
  const removed = new Set<string>()
  for (const n of override.removed) if (!internal.has(n)) removed.add(n)
  const added = override.added.filter((n) => !internal.has(n))
  return { removed, added }
}

/** 在继承默认 base 上应用会话 delta：removed 移除非内部项，added 仅接受池内/预设域/允许/可用工具。 */
export function applyOverrideToBase(
  baseSet: readonly string[],
  info: SessionOverrideInfo,
  env: OverrideEnv,
): string[] {
  const out = new Set<string>()
  for (const n of baseSet) {
    if (env.internal.has(n) || !info.removed.has(n)) out.add(n)
  }
  for (const n of info.added) {
    if (out.has(n)) continue
    const rec = env.pool.byName.get(n)
    if (!rec || !rec.registered) continue
    if (env.universe !== null && !env.universe.has(n)) continue
    if (env.denied.has(n)) continue
    if (env.allowed !== null && !env.allowed.has(n)) continue
    if (rec.availability !== null && !rec.availability.available) continue
    out.add(n)
  }
  return [...out]
}
