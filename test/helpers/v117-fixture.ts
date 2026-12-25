import { normalizeConfig } from '../../src/config.js'
import { PoolRegistry } from '../../src/pool/pool.js'

export const DEFS = [
  { name: 'a1', description: 'a1 tool', parameters: {} },
  { name: 'a2', description: 'a2 tool', parameters: {} },
  { name: 'b1', description: 'b1 tool', parameters: {} },
]

export function makePoolAndCfg(): {
  pool: PoolRegistry
  cfg: ReturnType<typeof normalizeConfig>['config']
} {
  const cfg = normalizeConfig({}).config
  const pool = new PoolRegistry(cfg, { now: () => 1000 })
  pool.rebuild(DEFS)
  pool.declare({
    schemaVersion: 1,
    plugin: { id: 'pa', version: '1' },
    tool: { name: 'a1' },
    tags: ['read'],
  })
  return { pool, cfg }
}
