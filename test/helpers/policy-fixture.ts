import { normalizeConfig, type Config } from '../../src/config.js'
import { PoolRegistry } from '../../src/pool/pool.js'

import type { StepContext } from '../../src/model/types.js'
export const DEFS = [
  { name: 'a_read', description: 'read a file', parameters: {} },
  { name: 'a_write', description: 'write a file', parameters: { type: 'object' } },
  { name: 'shell', description: 'run shell command', parameters: {} },
  { name: 'test_run', description: 'run tests', parameters: {} },
  { name: 'misc', description: 'unmanaged tool', parameters: {} },
]
export const MANIFESTS = [
  {
    schemaVersion: 1,
    plugin: { id: 'pa', version: '1' },
    tool: { name: 'a_read' },
    tags: ['read', 'file'],
    keywords: ['readme'],
    hints: { baseCandidate: true },
  },
  {
    schemaVersion: 1,
    plugin: { id: 'pa', version: '1' },
    tool: { name: 'a_write' },
    tags: ['write', 'file'],
    keywords: ['todo'],
  },
  {
    schemaVersion: 1,
    plugin: { id: 'pb', version: '1' },
    tool: { name: 'shell' },
    tags: ['shell'],
    keywords: ['bash'],
  },
  {
    schemaVersion: 1,
    plugin: { id: 'pc', version: '1' },
    tool: { name: 'test_run' },
    tags: ['test'],
    keywords: ['vitest'],
  },
]

export function makePool(config: Record<string, unknown> = {}): {
  pool: PoolRegistry
  cfg: Config
} {
  // v1.20：默认策略已改为 progressive；既有策略用例显式测试传统 pass-through 语义
  const cfg = normalizeConfig({
    unmanagedPolicy: 'pass-through',
    admissionPolicy: 'legacy-cap',
    ...config,
  }).config
  const pool = new PoolRegistry(cfg, { now: () => 1000 })
  pool.rebuild(DEFS)
  for (const m of MANIFESTS) pool.declare(m)
  return { pool, cfg }
}

export function ctx(over: Partial<StepContext> = {}): StepContext {
  return {
    stepKey: 's1',
    messages: [],
    workspaceFacts: [],
    now: 1000,
    ptc: false,
    workspaceView: null,
    ...over,
  }
}
