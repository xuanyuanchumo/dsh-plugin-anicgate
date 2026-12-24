/**
 * v1.31：配置页纯数据模型域（从 client/pages/Config.ts 拆分）。
 * 负责按路径读写草稿对象、数值规格表 NUM_SPECS 与保存前数值草稿规范化（范围/整数/0-or-minPositive 校验）；
 * 不依赖 React 运行时或 DOM，组件只读取 L/getPath/setPath/asText/normalizeNumberDraft。
 */
import { CONFIG_LIMITS } from '../../../shared/limits.js'
import { t } from '../../i18n/dict.js'

export type Obj = Record<string, unknown>
export const L = CONFIG_LIMITS

export function getPath(obj: Obj, path: string): unknown {
  let cur: unknown = obj
  for (const key of path.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined
    cur = (cur as Obj)[key]
  }
  return cur
}

export function asText(v: unknown): string {
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return ''
}

export function setPath(obj: Obj, path: string, value: unknown): Obj {
  const next = JSON.parse(JSON.stringify(obj)) as Obj
  const parts = path.split('.')
  let cur: Obj = next
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i] as string
    if (typeof cur[key] !== 'object' || cur[key] === null) cur[key] = {}
    cur = cur[key] as Obj
  }
  cur[parts[parts.length - 1] as string] = value
  return next
}

export interface NumSpec {
  path: string
  min: number
  max: number
  integer: boolean
  /** v1.10：0 或 [positiveMin, max]（idleDemoteDays 语义）。 */
  positiveMin?: number
}

export const NUM_SPECS: readonly NumSpec[] = [
  { path: 'maxPoolTools', min: L.maxPoolTools.min, max: L.maxPoolTools.max, integer: true },
  { path: 'maxBaseTools', min: L.maxBaseTools.min, max: L.maxBaseTools.max, integer: true },
  { path: 'maxActiveTools', min: L.maxActiveTools.min, max: L.maxActiveTools.max, integer: true },
  {
    path: 'maxActiveTokens',
    min: L.maxActiveTokens.min,
    max: L.maxActiveTokens.max,
    integer: true,
  },
  {
    path: 'maxUnlockPerStep',
    min: L.maxUnlockPerStep.min,
    max: L.maxUnlockPerStep.max,
    integer: true,
  },
  {
    path: 'promoteAfterCalls',
    min: L.promoteAfterCalls.min,
    max: L.promoteAfterCalls.max,
    integer: true,
  },
  {
    path: 'dynamicBudgetReserveRatio',
    min: L.dynamicBudgetReserveRatio.min,
    max: L.dynamicBudgetReserveRatio.max,
    integer: false,
  },
  {
    path: 'tokenWarnRatio',
    min: L.tokenWarnRatio.min,
    max: L.tokenWarnRatio.max,
    integer: false,
  },
  {
    path: 'autoUnlockThreshold',
    min: L.autoUnlockThreshold.min,
    max: L.autoUnlockThreshold.max,
    integer: false,
  },
  {
    path: 'unlockCooldownSteps',
    min: L.unlockCooldownSteps.min,
    max: L.unlockCooldownSteps.max,
    integer: true,
  },
  { path: 'debounceMs', min: L.debounceMs.min, max: L.debounceMs.max, integer: true },
  { path: 'maxSessions', min: L.maxSessions.min, max: L.maxSessions.max, integer: true },
  {
    path: 'audit.retentionDays',
    min: L.audit.retentionDays.min,
    max: L.audit.retentionDays.max,
    integer: true,
  },
  {
    path: 'audit.maxEntries',
    min: L.audit.maxEntries.min,
    max: L.audit.maxEntries.max,
    integer: true,
  },
  {
    path: 'metrics.stepBufferSize',
    min: L.metrics.stepBufferSize.min,
    max: L.metrics.stepBufferSize.max,
    integer: true,
  },
  {
    path: 'metrics.churnWarnPer20Steps',
    min: L.metrics.churnWarnPer20Steps.min,
    max: L.metrics.churnWarnPer20Steps.max,
    integer: true,
  },
  // v1.28：持久化配置（与服务端 CONFIG_LIMITS.persistence 同源）
  {
    path: 'persistence.sessionTtlHours',
    min: L.persistence.sessionTtlHours.min,
    max: L.persistence.sessionTtlHours.max,
    integer: true,
  },
  {
    path: 'persistence.maxSessionSnapshots',
    min: L.persistence.maxSessionSnapshots.min,
    max: L.persistence.maxSessionSnapshots.max,
    integer: true,
  },
  {
    path: 'persistence.flushDebounceMs',
    min: L.persistence.flushDebounceMs.min,
    max: L.persistence.flushDebounceMs.max,
    integer: true,
  },
  {
    path: 'workspace.maxWorkspaces',
    min: L.workspace.maxWorkspaces.min,
    max: L.workspace.maxWorkspaces.max,
    integer: true,
  },
  {
    path: 'workspace.maxPinnedTools',
    min: L.workspace.maxPinnedTools.min,
    max: L.workspace.maxPinnedTools.max,
    integer: true,
  },
  {
    path: 'workspace.maxDeniedTools',
    min: L.workspace.maxDeniedTools.min,
    max: L.workspace.maxDeniedTools.max,
    integer: true,
  },
  {
    path: 'workspace.autoPull.minCalls',
    min: L.workspace.autoPull.minCalls.min,
    max: L.workspace.autoPull.minCalls.max,
    integer: true,
  },
  {
    path: 'workspace.autoPull.minSessions',
    min: L.workspace.autoPull.minSessions.min,
    max: L.workspace.autoPull.minSessions.max,
    integer: true,
  },
  {
    path: 'workspace.autoPull.windowDays',
    min: L.workspace.autoPull.windowDays.min,
    max: L.workspace.autoPull.windowDays.max,
    integer: true,
  },
  {
    path: 'workspace.autoPull.cooldownDays',
    min: L.workspace.autoPull.cooldownDays.min,
    max: L.workspace.autoPull.cooldownDays.max,
    integer: true,
  },
  {
    path: 'workspace.autoPull.maxPerWeek',
    min: L.workspace.autoPull.maxPerWeek.min,
    max: L.workspace.autoPull.maxPerWeek.max,
    integer: true,
  },
  {
    path: 'workspace.autoPull.idleDemoteDays',
    min: L.workspace.autoPull.idleDemoteDays.min,
    max: L.workspace.autoPull.idleDemoteDays.max,
    integer: true,
    positiveMin: L.workspace.autoPull.idleDemoteDays.minPositive,
  },
]

/**
 * v1.10：输入期间允许数值字段承载原始字符串（修复受控 number 输入无法键入小数/清空的问题），
 * 保存前统一解析为数字并做范围/整数/0-or-minPositive 校验；返回错误路径不拼接用户输入以外的内容。
 */
export function normalizeNumberDraft(
  draft: Obj,
): { ok: true; value: Obj } | { ok: false; error: string } {
  let next = draft
  for (const spec of NUM_SPECS) {
    const raw = getPath(draft, spec.path)
    let n: number
    if (typeof raw === 'number' && Number.isFinite(raw)) n = raw
    else if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw)))
      n = Number(raw)
    else {
      return {
        ok: false,
        error: `${spec.path}: ${t('gateway.config.numberInvalid', {
          field: spec.path,
          min: spec.min,
          max: spec.max,
          kind: t(
            spec.integer ? 'gateway.config.numberKind.integer' : 'gateway.config.numberKind.number',
          ),
        })}`,
      }
    }
    if (spec.integer && !Number.isInteger(n)) {
      return {
        ok: false,
        error: `${spec.path}: ${t('gateway.config.numberInvalid', {
          field: spec.path,
          min: spec.min,
          max: spec.max,
          kind: t('gateway.config.numberKind.integer'),
        })}`,
      }
    }
    if (n < spec.min || n > spec.max) {
      return {
        ok: false,
        error: `${spec.path}: ${t('gateway.config.numberInvalid', {
          field: spec.path,
          min: spec.min,
          max: spec.max,
          kind: t(
            spec.integer ? 'gateway.config.numberKind.integer' : 'gateway.config.numberKind.number',
          ),
        })}`,
      }
    }
    if (spec.positiveMin !== undefined && n > 0 && n < spec.positiveMin) {
      return {
        ok: false,
        error: `${spec.path}: 0 ${t('gateway.common.off')} / ${spec.positiveMin}–${spec.max}`,
      }
    }
    if (typeof raw !== 'number' || raw !== n) next = setPath(next, spec.path, n)
  }
  const baseTools = getPath(next, 'baseTools')
  if (Array.isArray(baseTools) && baseTools.length > L.baseToolsMax) {
    return { ok: false, error: t('gateway.config.baseToolsLimit', { max: L.baseToolsMax }) }
  }
  return { ok: true, value: next }
}
