import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, normalizeConfig } from '../src/config.js'
import {
  PoolRegistry,
  validateAvailability,
  validateManifest,
  buildKeywords,
} from '../src/pool/pool.js'
import type { AuditEvent } from '../src/contracts.js'

const manifest = (name: string, plugin = 'p1', extra: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  plugin: { id: plugin, version: '1.0.0' },
  tool: { name },
  tags: ['read'],
  ...extra,
})

function setup(config: Record<string, unknown> = {}) {
  const audits: Array<Omit<AuditEvent, 'ts'>> = []
  let now = 1_000_000
  const cfg = normalizeConfig(config).config
  const pool = new PoolRegistry(cfg, { now: () => now, onAudit: (e) => audits.push(e) })
  return { pool, audits, tick: (ms: number) => (now += ms), cfg }
}

describe('validateManifest', () => {
  it('accepts a valid manifest and normalizes keywords', () => {
    const r = validateManifest(
      manifest('file_read', 'p1', {
        keywords: ['ＦＩＬＥ', 'bad keyword', 3, 'a', 'file', 'ok_2'],
        hints: { baseCandidate: true, unlockPolicy: 'auto' },
      }),
    )
    expect(r.ok).toBe(true)
    expect(r.manifest?.keywords).toEqual(['file', 'ok_2'])
    expect(r.warnings).toContain('KEYWORD_DROPPED')
    expect(r.manifest?.hints?.baseCandidate).toBe(true)
  })

  it('rejects invalid shapes, oversized payloads and bad schema versions', () => {
    expect(validateManifest(null).code).toBe('GW-E-101')
    expect(validateManifest({ ...manifest('a1'), extra: 1 }).ok).toBe(false)
    expect(validateManifest({ ...manifest('a1'), schemaVersion: 2 }).code).toBe('GW-E-103')
    expect(validateManifest({ ...manifest('a1'), tool: { name: 'Bad Name' } }).ok).toBe(false)
    expect(
      validateManifest({ ...manifest('a1'), plugin: { id: 'x', version: '1', z: 1 } }).ok,
    ).toBe(false)
    expect(validateManifest(manifest('a1', 'p1', { tags: [] })).ok).toBe(false)
    expect(
      validateManifest(manifest('a1', 'p1', { tags: ['t', 't', 't', 't', 't', 't'] })).manifest
        ?.tags,
    ).toEqual(['t'])
    expect(validateManifest(manifest('a1', 'p1', { keywords: 'x' })).ok).toBe(false)
    expect(validateManifest(manifest('a1', 'p1', { hints: { nope: 1 } })).ok).toBe(false)
    expect(validateManifest(manifest('a1', 'p1', { hints: { baseCandidate: 'y' } })).ok).toBe(false)
    expect(validateManifest(manifest('a1', 'p1', { hints: { autoUnlock: 1 } })).ok).toBe(false)
    expect(validateManifest(manifest('a1', 'p1', { hints: { unlockPolicy: 'x' } })).ok).toBe(false)
    expect(
      validateManifest(
        manifest('a1', 'p1', { hints: { baseCandidate: true, unlockPolicy: 'manual' } }),
      ).manifest?.hints?.baseCandidate,
    ).toBe(false)
    expect(validateManifest(manifest('a1', 'p1', { hints: { autoUnlock: true } })).ok).toBe(true)
    expect(validateManifest(manifest('a1', 'p1', { keywords: ['ok'] })).manifest?.keywords).toEqual(
      ['ok'],
    )
    expect(
      validateManifest(manifest('a1', 'p1', { keywords: ['bad keyword'] })).manifest?.keywords,
    ).toBeUndefined()
    expect(validateManifest({ ...manifest('a1'), blob: 'x'.repeat(5000) }).code).toBe('GW-E-102')
    const big = validateManifest({
      ...manifest('a1'),
      keywords: Array.from({ length: 5 }, (_, i) => `kw${i}`),
      hints: { baseCandidate: true },
    })
    expect(big.ok).toBe(true)
  })

  it('strips invalid tags with TAGS_DROPPED and rejects bad plugin ids / versions', () => {
    const r = validateManifest(
      manifest('file_read', 'p1', { tags: ['read', 'Bad Tag', '-x', 'read', 'a_b'] }),
    )
    expect(r.ok).toBe(true)
    expect(r.manifest?.tags).toEqual(['read'])
    expect(r.warnings).toContain('TAGS_DROPPED')
    expect(validateManifest(manifest('a1', 'Bad!')).ok).toBe(false)
    expect(
      validateManifest({ ...manifest('a1'), plugin: { id: 'p1', version: '1.0\u0000' } }).ok,
    ).toBe(false)
  })

  it('validates availability reports', () => {
    expect(validateAvailability(null).ok).toBe(false)
    expect(
      validateAvailability({ toolName: 'a1', available: true, revision: 0, checkedAt: 'now' }).ok,
    ).toBe(false)
    expect(
      validateAvailability({ toolName: 'a1', available: true, revision: 1, checkedAt: 'now', x: 1 })
        .ok,
    ).toBe(false)
    const r = validateAvailability({
      toolName: 'a1',
      available: false,
      reasonCode: 'WHATEVER',
      reasonText: 'bad\u0000text',
      revision: 2,
      checkedAt: 't',
    })
    expect(r.ok).toBe(true)
    expect(r.report?.reasonCode).toBe('UNKNOWN')
    expect(r.report?.reasonText).toBe('badtext')
    expect(
      validateAvailability({ toolName: 'a1', available: true, revision: 1, checkedAt: 't' }).report
        ?.reasonCode,
    ).toBeUndefined()
  })

  it('builds keywords from name, manifest and config', () => {
    const cfg = normalizeConfig({ toolKeywords: { file_read: ['file', 'extra'] } }).config
    const m = validateManifest(manifest('file_read', 'p1', { keywords: ['read'] })).manifest!
    expect(buildKeywords('file_read', m, cfg)).toEqual(['file', 'read', 'extra'])
    expect(buildKeywords('file_read', null, DEFAULT_CONFIG)).toEqual(['file', 'read'])
  })
})

describe('PoolRegistry', () => {
  const defs = [
    { name: 'file_read', description: 'read file', parameters: { type: 'object' } },
    { name: 'file_write', description: 'write file', parameters: { type: 'object' } },
    { name: 'shell', description: 'run shell', parameters: {} },
  ]

  it('rebuilds snapshots with stable versions', () => {
    const { pool } = setup()
    const s1 = pool.rebuild(defs)
    expect(s1.all.map((r) => r.name)).toEqual(['file_read', 'file_write', 'shell'])
    expect(s1.unmanagedCount).toBe(3)
    expect(s1.overflow).toBe(0)
    expect(s1.totalTokens).toBeGreaterThan(0)
    const s2 = pool.rebuild(defs)
    expect(s2.version).toBe(s1.version)
    const s3 = pool.rebuild([...defs, { name: 'extra', description: 'x', parameters: {} }])
    expect(s3.version).toBe(s1.version + 1)
    expect(s3.all).toHaveLength(4)
    const s4 = pool.rebuild([defs[0]!])
    expect(s4.all.map((r) => r.name)).toEqual(['file_read'])
    // invalid / duplicate names ignored
    const s5 = pool.rebuild([...defs, { name: 'Bad' }, defs[0]!])
    expect(s5.all).toHaveLength(3)
  })

  it('never truncates tools and dynamically expands pool capacity (v1.25)', () => {
    const { pool } = setup({ maxPoolTools: 2 })
    const s = pool.rebuild(defs)
    expect(s.all).toHaveLength(3)
    expect(s.overflow).toBe(0)
    expect(s.overflowNames).toEqual([])
    expect(s.names).toEqual(['file_read', 'file_write', 'shell'])
    expect(s.capacity).toBe(3)
    expect(s.capacityExpanded).toBe(true)
  })

  it('tracks guidance / deferLoading in digest and tokens, and updates dynamic capacity on config change', () => {
    const { pool, cfg } = setup({ maxPoolTools: 2 })
    const guided = defs.map((d, i) =>
      i === 0 ? { ...d, guidance: 'read carefully', deferLoading: true } : d,
    )
    let s = pool.rebuild(guided)
    expect(s.overflowNames).toEqual([])
    expect(s.all).toHaveLength(3)
    const rec = s.byName.get('file_read')!
    expect(rec.guidance).toBe('read carefully')
    expect(rec.deferLoading).toBe(true)
    const digest0 = rec.defDigest
    const guided2 = guided.map((d, i) => (i === 0 ? { ...d, guidance: 'read very carefully' } : d))
    s = pool.rebuild(guided2)
    expect(s.byName.get('file_read')!.defDigest).not.toBe(digest0)
    pool.setConfig(normalizeConfig({ maxPoolTools: 5 }, cfg).config)
    s = pool.current()
    expect(s.all).toHaveLength(3)
    expect(s.overflow).toBe(0)
    expect(s.overflowNames).toEqual([])
    expect(s.capacity).toBe(5)
    expect(s.capacityExpanded).toBe(false)
  })

  it('declares before or after registration, binds and rolls back', () => {
    const { pool, audits } = setup()
    const disposeEarly = pool.declare(manifest('file_read'))
    expect(pool.pendingCount()).toBe(1)
    let s = pool.rebuild(defs)
    expect(s.byName.get('file_read')?.manifestStatus).toBe('managed')
    expect(s.byName.get('file_read')?.pluginId).toBe('p1')
    expect(s.byName.get('file_read')?.tags).toEqual(['read'])
    expect(pool.pendingCount()).toBe(0)
    disposeEarly() // 已绑定：幂等撤销后回到 unmanaged
    expect(pool.current().byName.get('file_read')?.manifestStatus).toBe('unmanaged')
    disposeEarly()

    const disposeAfter = pool.declare(manifest('file_write', 'p2', { keywords: ['write'] }))
    expect(pool.current().byName.get('file_write')?.manifestStatus).toBe('managed')
    // 同工具重新声明覆盖旧声明（旧 disposer 不生效）
    const disposeNew = pool.declare(manifest('file_write', 'p3'))
    expect(pool.current().byName.get('file_write')?.pluginId).toBe('p3')
    disposeAfter()
    expect(pool.current().byName.get('file_write')?.pluginId).toBe('p3')
    disposeNew()
    expect(pool.current().byName.get('file_write')?.manifestStatus).toBe('unmanaged')

    // 无效声明 → 审计拒绝；挂起声明可在注册前撤销
    const disposerBad = pool.declare({ bad: true })
    disposerBad()
    expect(audits.some((a) => a.kind === 'manifest_rejected')).toBe(true)
    const d = pool.declare(manifest('shell'))
    d()
    expect(pool.pendingCount()).toBe(0)
  })

  it('expires pending declarations after TTL', () => {
    const { pool, audits, tick } = setup()
    pool.declare(manifest('shell'))
    tick(61_000)
    expect(pool.sweepPending()).toBe(1)
    expect(pool.pendingCount()).toBe(0)
    expect(audits.some((a) => a.reasonCode === 'GW-E-104')).toBe(true)
    pool.declare(manifest('shell'))
    tick(61_000)
    pool.rebuild([{ name: 'shell', description: 's', parameters: {} }])
    expect(pool.pendingCount()).toBe(0)
    expect(pool.current().byName.get('shell')?.manifestStatus).toBe('unmanaged')
    const d1 = pool.declare(manifest('shell'))
    expect(pool.current().byName.get('shell')?.manifestStatus).toBe('managed')
    const d2 = pool.declare(manifest('shell', 'p9')) // 重新声明覆盖
    expect(pool.current().byName.get('shell')?.pluginId).toBe('p9')
    d1()
    expect(pool.current().byName.get('shell')?.pluginId).toBe('p9')
    d2()
    expect(pool.current().byName.get('shell')?.manifestStatus).toBe('unmanaged')
  })

  it('tracks availability with per-plugin high-water revision and rollback', () => {
    const { pool, audits } = setup()
    pool.rebuild(defs)
    pool.declare(manifest('shell', 'p1'))
    pool.rebuild(defs)
    const dispose1 = pool.reportAvailability({
      toolName: 'shell',
      available: false,
      reasonCode: 'SERVICE_DOWN',
      revision: 2,
      checkedAt: 't',
    })
    expect(pool.current().byName.get('shell')?.availability?.available).toBe(false)
    expect(pool.current().availableNames.has('shell')).toBe(false)
    // 陈旧 revision 被丢弃
    const stale = pool.reportAvailability({
      toolName: 'shell',
      available: true,
      revision: 1,
      checkedAt: 't',
    })
    stale()
    expect(pool.current().byName.get('shell')?.availability?.available).toBe(false)
    expect(audits.some((a) => a.reasonCode === 'GW-E-105')).toBe(true)
    // 同 revision 也被视为陈旧
    const same = pool.reportAvailability({
      toolName: 'shell',
      available: true,
      revision: 2,
      checkedAt: 't',
    })
    expect(pool.current().byName.get('shell')?.availability?.available).toBe(false)
    same()
    dispose1()
    expect(pool.current().byName.get('shell')?.availability).toBeNull()
    expect(pool.current().availableNames.has('shell')).toBe(true)

    // 批量上报 + 未知工具（按 tool:name 分桶）
    const disposeBatch = pool.reportAvailabilityBatch([
      { toolName: 'shell', available: false, revision: 5, checkedAt: 't' },
      { toolName: 'ghost', available: false, revision: 1, checkedAt: 't' },
      'bad',
    ])
    expect(pool.current().byName.get('shell')?.availability?.revision).toBe(5)
    disposeBatch()
    expect(pool.current().byName.get('shell')?.availability).toBeNull()
    expect(
      audits.some((a) => a.kind === 'manifest_rejected' && a.detail?.target === 'availability'),
    ).toBe(true)
    // 单工具无 bucket 的无效上报
    expect(
      pool.reportAvailability({ toolName: 'shell', available: false, revision: 9, checkedAt: 't' }),
    ).toBeTypeOf('function')
  })

  it('buffers unattributed availability for 500ms and invalidates on plugin version change', () => {
    const { pool, tick } = setup()
    const ghostDef = { name: 'ghost', description: 'g', parameters: {} }
    pool.rebuild(defs.slice(0, 2)) // ghost 未注册
    pool.reportAvailability({
      toolName: 'ghost',
      available: false,
      reasonCode: 'SERVICE_DOWN',
      revision: 3,
      checkedAt: 't',
    })
    expect(pool.current().byName.get('ghost')).toBeUndefined()
    // 紧邻 declare + register：缓冲的可用性生效
    pool.declare(manifest('ghost', 'p2'))
    pool.rebuild([...defs.slice(0, 2), ghostDef])
    expect(pool.current().byName.get('ghost')?.availability?.available).toBe(false)
    // 同 plugin.id 新版本声明：重置高水位并作废旧可用性
    pool.declare({ ...manifest('ghost', 'p2'), plugin: { id: 'p2', version: '2.0.0' } })
    pool.rebuild([...defs.slice(0, 2), ghostDef])
    expect(pool.current().byName.get('ghost')?.availability).toBeNull()
    // 未归属上报超过 500ms 未等到 declare：rebuild 时丢弃，不污染新注册记录
    pool.reportAvailability({
      toolName: 'late',
      available: false,
      revision: 1,
      checkedAt: 't',
    })
    tick(600)
    pool.declare(manifest('late', 'p3'))
    pool.rebuild([
      ...defs.slice(0, 2),
      ghostDef,
      { name: 'late', description: 'l', parameters: {} },
    ])
    expect(pool.current().byName.get('late')?.availability).toBeNull()
  })

  it('updates keywords when config changes and survives definition digest change', () => {
    const { pool, cfg } = setup()
    pool.rebuild(defs)
    const before = pool.current().version
    pool.setConfig(normalizeConfig({ toolKeywords: { file_read: ['kw1'] } }, cfg).config)
    expect(pool.current().version).toBeGreaterThan(before)
    expect(pool.current().byName.get('file_read')?.keywords).toContain('kw1')
    const digest0 = pool.current().byName.get('file_read')!.defDigest
    const s = pool.rebuild([
      { name: 'file_read', description: 'changed', parameters: {} },
      ...defs.slice(1),
    ])
    expect(s.byName.get('file_read')?.defDigest).not.toBe(digest0)
    // 重复声明同一 manifest 引用时 disposer 回滚到首个声明
    pool.declare(manifest('file_write', 'p1'))
    expect(pool.current().byName.get('file_write')?.manifestStatus).toBe('managed')
    pool.rebuild([])
    expect(pool.current().all).toHaveLength(0)
  })

  it('preserves registration order across incremental rebuilds (v1.9 A2)', () => {
    const { pool } = setup()
    const d = (name: string) => ({ name, description: name, parameters: {} })
    let s = pool.rebuild([d('b1'), d('a1')])
    expect(s.names).toEqual(['b1', 'a1'])
    // 新增工具必须追加到既有登记序之后，不得插回 0 造成池序抖动
    s = pool.rebuild([d('b1'), d('a1'), d('c1')])
    expect(s.names).toEqual(['b1', 'a1', 'c1'])
    // 宿主返回定义顺序变化不影响既有登记序
    s = pool.rebuild([d('a1'), d('c1'), d('b1')])
    expect(s.names).toEqual(['b1', 'a1', 'c1'])
    // 移除后重新注册获得新的更高序号，排在最后
    s = pool.rebuild([d('a1'), d('c1')])
    expect(s.names).toEqual(['a1', 'c1'])
    s = pool.rebuild([d('a1'), d('c1'), d('b1')])
    expect(s.names).toEqual(['a1', 'c1', 'b1'])
  })

  it('keeps newly registered tools without truncation and expands capacity (v1.25)', () => {
    const { pool } = setup({ maxPoolTools: 2 })
    const d = (name: string) => ({ name, description: name, parameters: {} })
    let s = pool.rebuild([d('a1'), d('b1')])
    expect(s.names).toEqual(['a1', 'b1'])
    expect(s.overflow).toBe(0)
    expect(s.overflowNames).toEqual([])
    expect(s.capacity).toBe(2)
    s = pool.rebuild([d('a1'), d('b1'), d('c1'), d('d1')])
    expect(s.names).toEqual(['a1', 'b1', 'c1', 'd1'])
    expect(s.overflow).toBe(0)
    expect(s.overflowNames).toEqual([])
    expect(s.capacity).toBe(4)
    expect(s.capacityExpanded).toBe(true)
  })

  it('freezes snapshots, syncs host tag clearing and reclaims tool high-water buckets (v1.10)', () => {
    const { pool } = setup({ maxPoolTools: 4 })
    const d = (name: string, tags?: string[]) => ({ name, description: name, parameters: {}, tags })
    pool.rebuild([d('u1', ['alpha']), d('a1')])
    const snap1 = pool.current()
    const rec1 = snap1.byName.get('u1')!
    expect(Object.isFrozen(rec1)).toBe(true)
    expect(rec1.tags).toEqual(['alpha'])
    // 宿主清空标签必须同步到记录，旧快照保持不可变
    pool.rebuild([d('u1', []), d('a1')])
    expect(pool.current().byName.get('u1')?.tags).toEqual([])
    expect(snap1.byName.get('u1')?.tags).toEqual(['alpha'])
    // 上报可用性后旧快照仍为 null，且记录冻结
    const dispose = pool.reportAvailability({
      toolName: 'a1',
      available: false,
      revision: 3,
      checkedAt: 't',
    })
    expect(snap1.byName.get('a1')?.availability).toBeNull()
    expect(pool.current().byName.get('a1')?.availability?.available).toBe(false)
    dispose()
    // 工具被移除后回收 tool: 高水位桶，重新加入可用低 revision 上报
    pool.rebuild([d('u1'), d('a1'), d('ghost_tool')])
    const dispose2 = pool.reportAvailability({
      toolName: 'ghost_tool',
      available: false,
      revision: 5,
      checkedAt: 't',
    })
    expect(pool.current().byName.get('ghost_tool')?.availability?.revision).toBe(5)
    pool.rebuild([d('u1'), d('a1')])
    pool.rebuild([d('u1'), d('a1'), d('ghost_tool')])
    const fresh = pool.reportAvailability({
      toolName: 'ghost_tool',
      available: false,
      revision: 1,
      checkedAt: 't',
    })
    expect(pool.current().byName.get('ghost_tool')?.availability?.revision).toBe(1)
    fresh()
    dispose2()
  })

  it('replaces a full batch under capacity without false overflow, rebinds keywords on cap change, resets availability on owner change (v1.11)', () => {
    const { pool, cfg } = setup({ maxPoolTools: 2 })
    const d = (name: string) => ({ name, description: name, parameters: {} })
    let s = pool.rebuild([d('a1'), d('b1')])
    expect(s.names).toEqual(['a1', 'b1'])
    // 整批替换：旧记录先剔除，不再占用容量导致新工具全部溢出
    s = pool.rebuild([d('c1'), d('d1')])
    expect(s.names).toEqual(['c1', 'd1'])
    expect(s.overflow).toBe(0)
    expect(s.overflowNames).toEqual([])
    // maxPoolTools 与 toolKeywords 同时热更新：既有记录也必须重算关键词
    pool.setConfig(
      normalizeConfig({ maxPoolTools: 3, toolKeywords: { c1: ['freshkw'] } }, cfg).config,
    )
    expect(pool.current().byName.get('c1')?.keywords).toContain('freshkw')
    expect(pool.current().all).toHaveLength(2)
    // 归属切换到新插件：旧归属的可用性上报清零，新插件低 revision 可重新申报
    pool.rebuild(defs)
    const disposeOld = pool.reportAvailability({
      toolName: 'shell',
      available: false,
      revision: 5,
      checkedAt: 't',
    })
    expect(pool.current().byName.get('shell')?.availability?.revision).toBe(5)
    pool.declare(manifest('shell', 'p2'))
    expect(pool.current().byName.get('shell')?.availability).toBeNull()
    pool.reportAvailability({ toolName: 'shell', available: true, revision: 1, checkedAt: 't' })
    expect(pool.current().byName.get('shell')?.availability).toEqual({
      available: true,
      revision: 1,
    })
    disposeOld()
  })
})

describe('v1.12 pool cap shrink and core manual/overflow fixes', () => {
  it('never evicts records when maxPoolTools shrinks and tracks dynamic capacity (v1.25)', () => {
    const { pool, cfg } = setup({ maxPoolTools: 4 })
    const d = (name: string) => ({ name, description: name, parameters: {} })
    let s = pool.rebuild([d('t1'), d('t2'), d('t3'), d('t4')])
    expect(s.names).toEqual(['t1', 't2', 't3', 't4'])
    expect(s.overflow).toBe(0)
    expect(s.capacity).toBe(4)
    pool.setConfig(normalizeConfig({ maxPoolTools: 2 }, cfg).config)
    s = pool.current()
    expect(s.names).toEqual(['t1', 't2', 't3', 't4'])
    expect(s.all).toHaveLength(4)
    expect(s.overflow).toBe(0)
    expect(s.overflowNames).toEqual([])
    expect(s.capacity).toBe(4)
    expect(s.capacityExpanded).toBe(true)
    // 提高软容量：保持原登记序，仅刷新容量元数据
    pool.setConfig(normalizeConfig({ maxPoolTools: 4 }, cfg).config)
    s = pool.current()
    expect(s.names).toEqual(['t1', 't2', 't3', 't4'])
    expect(s.overflow).toBe(0)
    expect(s.overflowNames).toEqual([])
    expect(s.capacity).toBe(4)
    expect(s.capacityExpanded).toBe(false)
    s = pool.rebuild([d('t4'), d('t3'), d('t1'), d('t2'), d('t5')])
    expect(s.names).toEqual(['t1', 't2', 't3', 't4', 't5'])
    expect(s.overflow).toBe(0)
    expect(s.capacity).toBe(5)
    expect(s.capacityExpanded).toBe(true)
  })
})
