/** 浏览器面板会话与最小工具集 DTO（v1.39 从 types.ts 按领域拆出；字段只增不减）。 */
import type { WorkspaceMode } from './types.js'

export interface WorkspaceSessionSummary {
  ref: string
  presetId?: string
  createdAt?: string
  source: 'host' | 'observed'
  runtimeIndex?: string
  runtimeState: 'live' | 'restored' | 'snapshot' | 'unseen'
  ptcBypass?: true
  workspaceIndex: string
  boundWorkspaceIndex?: string
  toolset: {
    mode: 'inherit' | 'custom'
    revision: number
    inheritedCount: number
    effectiveCount: number
    addedCount: number
    removedCount: number
    conflictCount: number
  }
}

export interface WorkspaceSessionList {
  index: string
  workspaceTitle: string
  total: number
  offset: number
  limit: number
  observedCount: number
  hostWorkspace?: { id: string; sessionCount: number }
  sessions: WorkspaceSessionSummary[]
}

export interface SessionToolsetConflict {
  tool: string
  code: string
  message?: string
}

export interface SessionToolItem {
  name: string
  pluginId: string | null
  tokens: number | null
  available: boolean
  internal: boolean
  inPreset: boolean
  inInheritedBase: boolean
  inSessionUniverse: boolean
  included: boolean
  origin: string
  state: string
  reasonCode?: string
}

export interface SessionToolsetDetail {
  ref: string
  workspaceIndex: string | null
  workspaceTitle?: string
  hostWorkspaceId?: string
  source: 'host' | 'observed' | 'runtime'
  presetId?: string
  presetKnown: boolean
  runtime: null | {
    index: string
    state: string
    steps: number
    baseCount?: number
    activeCount?: number
    visibleCount?: number
    ptcBypass?: true
  }
  inherited: {
    presetId: string | null
    presetKnown: boolean
    presetToolCount: number
    baseTools: string[]
    workspacePinned: string[]
    suspended: string[]
    baseActive: boolean
    workspaceMode: WorkspaceMode
  }
  override: {
    mode: 'inherit' | 'custom'
    revision: number
    added: string[]
    removed: string[]
    updatedAt?: number
  }
  effective: {
    baseTools: string[]
    pinnedTools: string[]
    addedTools: string[]
    removedTools: string[]
    conflicts: SessionToolsetConflict[]
  }
  tools: SessionToolItem[]
  revision: number
}
