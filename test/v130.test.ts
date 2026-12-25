import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeConfig } from '../src/config.js'
import {
  derivePresetToolset,
  deriveSessionUniverse,
  isPresetToolsetBaseEnabled,
  type PresetScopeSession,
  type PresetScopeSources,
} from '../src/gateway/preset-scope.js'
import { computeHiddenCallVerdict } from '../src/gateway/hidden-verdict.js'
import { expandQueryTerms, sanitizeDiscoverText } from '../src/gateway/discover.js'
import {
  computePreview,
  countChanges,
  DEFAULT_LIMITS,
  draftDiff,
  draftFromDetail,
  groupStateOf,
  patchFromDraft,
  stateOf,
  type Draft,
} from '../src/client/pages/workspaces/model.js'
import type { Config } from '../src/config.js'
import type { PoolSnapshot, SessionState, ToolRecord } from '../src/model/types.js'
import type { WorkspaceDetail, WorkspaceDetailTool } from '../src/client/types.js'

const ROOT = process.cwd()
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')
const lineCount = (rel: string): number => read(rel).split(/\r?\n/).length

describe('v1.30 gateway core modularization', () => {
  it('extracts pure domains from core.ts and keeps core below the governance threshold', () => {
    const core = [
      'core.ts',
      'core-base.ts',
      'core-config-pool.ts',
      'core-preset.ts',
      'core-pre-step.ts',
      'core-agent.ts',
      'core-visible.ts',
      'core-policy.ts',
      'core-service.ts',
    ]
      .map((f) => read(`src/gateway/${f}`))
      .join('\n')
    for (const mod of [
      './preset-scope.js',
      './hidden-verdict.js',
      './explain.js',
      './discover.js',
      './tools-command.js',
      './pool-view.js',
      './status-builder.js',
    ]) {
      expect(core).toContain(`from '${mod}'`)
    }
    // 原实现已迁移：core 中不再重复定义这些纯函数
    expect(core).not.toContain('export function sanitizeDiscoverText')
    expect(core).not.toContain('export function computeHiddenCallVerdict')
    expect(lineCount('src/gateway/core.ts')).toBeLessThanOrEqual(3100)
    expect(lineCount('src/gateway/core.ts')).toBeLessThan(3705)
    for (const rel of [
      'src/gateway/preset-scope.ts',
      'src/gateway/hidden-verdict.ts',
      'src/gateway/explain.ts',
      'src/gateway/discover.ts',
      'src/gateway/tools-command.ts',
      'src/gateway/pool-view.ts',
      'src/gateway/status-builder.ts',
      'src/client/pages/workspaces/model.ts',
      'src/client/pages/workspaces/list-bar.ts',
      'src/client/pages/workspaces/scope-editor.ts',
    ]) {
      expect(lineCount(rel)).toBeLessThanOrEqual(400)
    }
  })

  it('splits the workspaces page model and presentational components out of Workspaces.ts', () => {
    const page = ['Workspaces.ts', 'workspaces/actions.ts', 'workspaces/editor.ts']
      .map((f) => read(`src/client/pages/${f}`))
      .join('\n')
    expect(page).toContain("from './workspaces/model.js'")
    expect(page).toContain("from './workspaces/list-bar.js'")
    expect(page).toContain("from './scope-editor.js'")
    expect(page).not.toContain('export function computePreview')
    expect(page).not.toContain('const scopePlugins = Array.from')
    expect(lineCount('src/client/pages/Workspaces.ts')).toBeLessThanOrEqual(1250)
    const listBar = read('src/client/pages/workspaces/list-bar.ts')
    expect(listBar).toContain('export function WorkspaceListBar')
    const scopeEditor = read('src/client/pages/workspaces/scope-editor.ts')
    expect(scopeEditor).toContain('export function ScopeEditor')
  })

  it('keeps version strings in sync for 1.30.0', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string }
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version: string }
    expect(pkg.version).toBe('1.37.0')
    expect(manifest.version).toBe('1.37.0')
    expect(read('src/contracts/diagnostics.ts')).toContain("API_VERSION = '1.37.0'")
    expect(read('src/gateway/core.ts')).toContain("const VERSION = '1.37.0'")
  })
})

describe('v1.30 extracted pure domain behavior', () => {
  const sources: PresetScopeSources = {
    presetAwareEnabled: true,
    hasPresetResolver: true,
    hostPresetTools: { standard: ['pwsh', 'read', 'team_root', 'gateway_tools'] },
    hostRootTools: new Set(['team_root', 'gateway_tools']),
    internalNames: ['gateway_tools'],
  }
  const session: PresetScopeSession = {
    presetId: 'standard',
    universeKnown: true,
    presetScopeNames: new Set(['pwsh', 'read', 'team_root']),
    hostExemptNames: new Set(),
    ptcBypass: false,
  }

  it('preset toolset strips internal and root tools (G-15) and builds the session universe', () => {
    expect(derivePresetToolset(session, sources)).toEqual(['pwsh', 'read'])
    // 映射缺失时回退预快照并剔除根作用域/内部入口
    const fallback = derivePresetToolset(session, { ...sources, hostPresetTools: {} })
    expect(fallback).toEqual(['pwsh', 'read'])
    // 根作用域未采集时保守返回空
    expect(
      derivePresetToolset(session, { ...sources, hostPresetTools: {}, hostRootTools: new Set() }),
    ).toEqual([])
    const universe = deriveSessionUniverse(session, sources)!
    expect(universe.has('pwsh')).toBe(true)
    expect(universe.has('gateway_tools')).toBe(true)
    expect(universe.has('team_root')).toBe(true)
    // 开关开启时预设常驻集启用；关闭时不启用
    expect(isPresetToolsetBaseEnabled(normalizeConfig({}).config)).toBe(true)
    expect(
      isPresetToolsetBaseEnabled(normalizeConfig({ presetToolsetBaseEnabled: false }).config),
    ).toBe(false)
    expect(isPresetToolsetBaseEnabled(normalizeConfig({ presetAwareEnabled: false }).config)).toBe(
      false,
    )
  })

  it('hidden call verdict keeps block-code precedence and feedback enqueue semantics', () => {
    const cfg: Config = normalizeConfig({
      unmanagedPolicy: 'progressive',
      autoUnlock: true,
    }).config
    const rec = (over: Partial<ToolRecord>): ToolRecord =>
      ({
        name: 'pwsh',
        registered: true,
        availability: { available: true },
        manifestStatus: 'unmanaged',
        tags: ['shell'],
        keywords: [],
        description: '',
        pluginId: null,
        ...over,
      }) as unknown as ToolRecord
    const pool = {
      names: ['pwsh'],
      all: [],
      byName: new Map([['pwsh', rec({})]]),
      internalNames: [],
    } as unknown as PoolSnapshot
    const state = {
      activeSet: new Set<string>(),
      denied: new Set<string>(),
      suspended: new Set<string>(),
      feedbackQueue: [] as string[],
    } as unknown as SessionState
    const base = {
      cfg,
      effectiveMode: 'scope-restrict' as const,
      pool,
      state,
      ptcBypass: false,
      hostExemptNames: new Set<string>(),
      toolName: 'pwsh',
      custom: false,
      viewDenied: null,
      viewAllowed: null,
      inUniverse: true,
    }
    const v = computeHiddenCallVerdict(base)
    expect(v.allow).toBe(false)
    expect(v.code).toBe('NOT_ACTIVE')
    expect(v.enqueueable).toBe(true)
    expect(v.enqueue).toBe(true)

    // USER_DENIED 优先于 WORKSPACE 系列与 NOT_ACTIVE
    const deniedState = { ...state, denied: new Set(['pwsh']) } as unknown as SessionState
    expect(computeHiddenCallVerdict({ ...base, state: deniedState }).code).toBe('USER_DENIED')
    // PTC 直通 + 用户禁止：仍阻断并标记 bypass
    expect(computeHiddenCallVerdict({ ...base, state: deniedState, ptcBypass: true })).toEqual({
      allow: false,
      code: 'USER_DENIED',
      bypass: true,
    })
    // 不在 universe 内 → PRESET_SCOPE_BLOCKED
    expect(computeHiddenCallVerdict({ ...base, inUniverse: false }).code).toBe(
      'PRESET_SCOPE_BLOCKED',
    )
    // 已在活跃集 → 放行
    const activeState = { ...state, activeSet: new Set(['pwsh']) } as unknown as SessionState
    expect(computeHiddenCallVerdict({ ...base, state: activeState })).toEqual({ allow: true })
  })

  it('discover helpers sanitize text and expand synonym terms deterministically', () => {
    expect(sanitizeDiscoverText('  a\u0000b\n\tc  ', 10)).toBe('a b c')
    expect(sanitizeDiscoverText('x'.repeat(20), 5)).toBe('xxxxx')
    const terms = expandQueryTerms('shell', { shell: ['pwsh', 'bash'] })
    expect(terms).toContain('shell')
    expect(terms).toContain('pwsh')
    expect(terms).toContain('bash')
    expect(expandQueryTerms('zzz-no-hit', { shell: ['pwsh'] })).toEqual(['zzz-no-hit'])
  })
})

describe('v1.30 workspaces client model', () => {
  const tool = (over: Partial<WorkspaceDetailTool>): WorkspaceDetailTool => ({
    name: 'pwsh',
    pluginId: 'official-shell',
    tags: ['shell'],
    tokens: 100,
    state: 'eligible',
    managed: true,
    inferred: false,
    available: true,
    eligibleByScope: true,
    baseCandidate: false,
    ...over,
  })
  const detail: WorkspaceDetail = {
    index: 'ws1',
    pathTail: 'demo',
    displayName: 'demo',
    mode: 'inherit',
    isHostWorkspace: false,
    hostWorkspace: null,
    scope: null,
    saved: null,
    revision: 1,
    tools: [
      tool({ name: 'pwsh', baseCandidate: true }),
      tool({ name: 'write', pluginId: 'official-fs', tags: ['write'] }),
      tool({ name: 'gone', available: false }),
    ],
    autoPull: { mode: 'suggest', effective: { maxPerWeek: 4 } },
    preview: {
      pinnedCount: 0,
      deniedCount: 0,
      eligibleCount: 3,
      seedCount: 1,
      seedTokens: 100,
      allTokens: 300,
      savedRatio: 0.667,
      conflicts: [],
      unmatched: { plugins: [], tools: [], tags: [] },
    },
  } as unknown as WorkspaceDetail

  it('derives draft, counts changes, diffs and builds patches without pin/deny overlap', () => {
    const base = draftFromDetail(detail)
    expect(base.pinned).toEqual([])
    const draft: Draft = { ...base, mode: 'custom', pinned: ['pwsh', 'write'], denied: ['write'] }
    expect(countChanges(base, draft)).toBeGreaterThan(0)
    const patch = patchFromDraft(draft)
    expect(patch.pinned).toEqual(['pwsh'])
    expect(patch.denied).toEqual([])
    const diff = draftDiff(base, draft)
    expect(diff.map((d) => d.field)).toContain('mode')
    expect(diff.map((d) => d.field)).toContain('pinned')
  })

  it('computes isomorphic local preview conflicts and group states', () => {
    const base = draftFromDetail(detail)
    const draft: Draft = {
      ...base,
      mode: 'custom',
      pinned: ['pwsh', 'gone', 'write'],
      denied: ['write'],
    }
    const preview = computePreview(detail, draft, DEFAULT_LIMITS)
    const codes = preview.conflicts.map((c) => `${c.tool}:${c.code}`)
    expect(codes).toContain('gone:WORKSPACE_PINNED_UNAVAILABLE')
    expect(codes).toContain('write:WORKSPACE_PINNED_DENIED')
    expect(preview.pinnedCount).toBe(1)
    expect(preview.seedCount).toBe(1)
    const tools = detail.tools
    expect(groupStateOf([tools[0]], draft)).toBe('pinned')
    expect(groupStateOf([tools[1]], draft)).toBe('denied')
    expect(groupStateOf([tools[0], tools[1]], draft)).toBe('mixed')
    expect(stateOf('pwsh', draft)).toBe('pinned')
    expect(stateOf('write', draft)).toBe('denied')
  })
})
