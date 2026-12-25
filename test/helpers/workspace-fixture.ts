import { normalizeConfig, type Config } from '../../src/config.js'
import { PoolRegistry } from '../../src/pool/pool.js'

export const DEFS = [
  { name: 'a1', description: 'a1 tool', parameters: {} },
  { name: 'a2', description: 'a2 tool', parameters: {} },
  { name: 'b1', description: 'b1 tool', parameters: {} },
  { name: 'c1', description: 'c1 tool', parameters: {} },
  { name: 'd1', description: 'd1 tool', parameters: {} },
  { name: 'destructive1', description: 'del', parameters: {} },
  { name: 'manual1', description: 'manual', parameters: {} },
]
export function manifests(
  pluginMap: Record<string, string>,
  over: Record<string, Record<string, unknown>> = {},
) {
  return Object.entries(pluginMap).map(([name, plugin]) => ({
    schemaVersion: 1,
    plugin: { id: plugin, version: '1' },
    tool: { name },
    tags: ['read'],
    ...over[name],
  }))
}
export const ALL_MANIFESTS = manifests(
  { a1: 'pa', a2: 'pa', b1: 'pb', c1: 'pc', d1: 'pd', destructive1: 'pd' },
  {
    destructive1: { tags: ['write', 'destructive'] },
    manual1: { tags: ['read'], hints: { unlockPolicy: 'manual' } },
  },
)

export function makePoolAndCfg(over: Record<string, unknown> = {}): {
  pool: PoolRegistry
  cfg: Config
} {
  const cfg = normalizeConfig(over).config
  const pool = new PoolRegistry(cfg, { now: () => 1000 })
  pool.rebuild(DEFS)
  for (const m of ALL_MANIFESTS) pool.declare(m)
  pool.declare({
    schemaVersion: 1,
    plugin: { id: 'pm', version: '1' },
    tool: { name: 'manual1' },
    tags: ['read'],
    hints: { unlockPolicy: 'manual' },
  })
  return { pool, cfg }
}
