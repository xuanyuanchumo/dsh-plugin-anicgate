import { CONFIG_LIMITS } from './shared/limits.js'
import { TOOL_NAME_RE } from './shared/tool-name.js'
import { DEFAULT_CONFIG, DEFAULT_PERSISTENCE } from './config/defaults.js'
export { DEFAULT_CONFIG, DEFAULT_SYNONYMS } from './config/defaults.js'
import type { Config, PersistenceConfig } from './config/types.js'
export type { Config, PersistenceConfig, WorkspaceConfig } from './config/types.js'
import {
  checkKeys,
  isRecord,
  pickBool,
  pickBridge,
  pickEnum,
  pickInt,
  pickKeywordMap,
  pickStringArray,
  pickWorkspace,
} from './config/validate.js'

/** v1.28：持久化配置范围统一来自 shared/limits.ts 的 CONFIG_LIMITS.persistence（单一事实来源）。 */
const PERSISTENCE_LIMITS = CONFIG_LIMITS.persistence

/** v1.24：默认开放准入；仅显式 legacy-cap 保留旧硬上限语义。 */
export function isOpenAdmission(cfg: Pick<Config, 'admissionPolicy'>): boolean {
  return cfg.admissionPolicy !== 'legacy-cap'
}

export interface ConfigResult {
  ok: boolean
  config: Config
  errors: string[]
}

/**
 * 校验并合并配置（未知字段拒绝；非法值不进入结果）。
 * `fallback` 用于热更新：`patch` 按嵌套对象浅合并到当前配置后统一校验。
 */
export function normalizeConfig(input: unknown, fallback: Config = DEFAULT_CONFIG): ConfigResult {
  const errors: string[] = []
  if (input === undefined || input === null) return { ok: true, config: fallback, errors }
  if (!isRecord(input)) return { ok: false, config: fallback, errors: ['config: expected object'] }
  checkKeys(
    input,
    [
      'enabled',
      'mode',
      'failMode',
      'unmanagedPolicy',
      'admissionPolicy',
      'discoveryToolEnabled',
      'autoBaseEnabled',
      'presetAwareEnabled',
      'presetToolsetBaseEnabled',
      'dynamicBaseEnabled',
      'promoteAfterCalls',
      'dynamicBudgetEnabled',
      'dynamicBudgetReserveRatio',
      'maxPoolTools',
      'baseTools',
      'maxBaseTools',
      'allowEmptyBase',
      'maxActiveTools',
      'maxActiveTokens',
      'maxUnlockPerStep',
      'tokenWarnRatio',
      'filterEnabled',
      'filterMode',
      'autoUnlock',
      'autoUnlockThreshold',
      'unlockCooldownSteps',
      'synonyms',
      'toolKeywords',
      'guardEnabled',
      'fallbackGuard',
      'ptcPolicy',
      'debounceMs',
      'maxSessions',
      'audit',
      'metrics',
      'statusToolEnabled',
      'workspace',
      'persistence',
      'bridge',
    ],
    'config',
    errors,
  )

  const num = (
    key: keyof Config,
    min: number,
    max: number,
    integer = true,
    transform?: (n: number) => number,
  ): number => {
    const raw = input[key]
    const fb = fallback[key] as number
    if (raw === undefined) return fb
    if (
      typeof raw !== 'number' ||
      !Number.isFinite(raw) ||
      (integer && !Number.isInteger(raw)) ||
      raw < min ||
      raw > max
    ) {
      errors.push(`config.${String(key)}: out of range`)
      return fb
    }
    return transform ? transform(raw) : raw
  }

  const auditRaw = input.audit
  const auditIn = isRecord(auditRaw) ? auditRaw : {}
  if (auditRaw !== undefined && !isRecord(auditRaw)) errors.push('config.audit: expected object')
  checkKeys(auditIn, ['retentionDays', 'maxEntries', 'logToHost'], 'config.audit', errors)

  const metricsRaw = input.metrics
  const metricsIn = isRecord(metricsRaw) ? metricsRaw : {}
  if (metricsRaw !== undefined && !isRecord(metricsRaw))
    errors.push('config.metrics: expected object')
  checkKeys(metricsIn, ['stepBufferSize', 'churnWarnPer20Steps'], 'config.metrics', errors)

  const persistenceRaw = input.persistence
  const persistenceIn = isRecord(persistenceRaw) ? persistenceRaw : {}
  if (persistenceRaw !== undefined && !isRecord(persistenceRaw))
    errors.push('config.persistence: expected object')
  checkKeys(
    persistenceIn,
    [
      'enabled',
      'cacheEnabled',
      'auditEnabled',
      'sessionTtlHours',
      'maxSessionSnapshots',
      'flushDebounceMs',
    ],
    'config.persistence',
    errors,
  )
  const pfb = fallback.persistence ?? DEFAULT_PERSISTENCE
  const persistence: PersistenceConfig = {
    enabled: pickBool(persistenceIn.enabled, pfb.enabled, 'config.persistence.enabled', errors),
    cacheEnabled: pickBool(
      persistenceIn.cacheEnabled,
      pfb.cacheEnabled,
      'config.persistence.cacheEnabled',
      errors,
    ),
    auditEnabled: pickBool(
      persistenceIn.auditEnabled,
      pfb.auditEnabled,
      'config.persistence.auditEnabled',
      errors,
    ),
    sessionTtlHours: pickInt(
      persistenceIn.sessionTtlHours,
      pfb.sessionTtlHours,
      PERSISTENCE_LIMITS.sessionTtlHours.min,
      PERSISTENCE_LIMITS.sessionTtlHours.max,
      'config.persistence.sessionTtlHours',
      errors,
    ),
    maxSessionSnapshots: pickInt(
      persistenceIn.maxSessionSnapshots,
      pfb.maxSessionSnapshots,
      PERSISTENCE_LIMITS.maxSessionSnapshots.min,
      PERSISTENCE_LIMITS.maxSessionSnapshots.max,
      'config.persistence.maxSessionSnapshots',
      errors,
    ),
    flushDebounceMs: pickInt(
      persistenceIn.flushDebounceMs,
      pfb.flushDebounceMs,
      PERSISTENCE_LIMITS.flushDebounceMs.min,
      PERSISTENCE_LIMITS.flushDebounceMs.max,
      'config.persistence.flushDebounceMs',
      errors,
    ),
  }

  const baseTools = pickStringArray(
    input.baseTools,
    fallback.baseTools,
    'config.baseTools',
    errors,
    CONFIG_LIMITS.baseToolsMax,
    TOOL_NAME_RE,
  )
  const synonyms = pickKeywordMap(
    input.synonyms,
    fallback.synonyms,
    'config.synonyms',
    errors,
    2000,
    16,
    /^[a-z][a-z0-9-]{0,31}$/,
    1,
  )
  const toolKeywords = pickKeywordMap(
    input.toolKeywords,
    fallback.toolKeywords,
    'config.toolKeywords',
    errors,
    200,
    16,
    TOOL_NAME_RE,
    2,
  )

  const config: Config = {
    enabled: pickBool(input.enabled, fallback.enabled, 'config.enabled', errors),
    mode: pickEnum(
      input.mode,
      fallback.mode,
      ['scope-restrict', 'dispatch-proxy', 'observe-only'],
      'config.mode',
      errors,
    ),
    failMode: pickEnum(
      input.failMode,
      fallback.failMode,
      ['open', 'closed'],
      'config.failMode',
      errors,
    ),
    unmanagedPolicy: pickEnum(
      input.unmanagedPolicy,
      fallback.unmanagedPolicy,
      ['progressive', 'pass-through', 'deny'],
      'config.unmanagedPolicy',
      errors,
    ),
    admissionPolicy: pickEnum<'open' | 'legacy-cap'>(
      input.admissionPolicy,
      fallback.admissionPolicy === 'legacy-cap' ? 'legacy-cap' : 'open',
      ['open', 'legacy-cap'],
      'config.admissionPolicy',
      errors,
    ),
    discoveryToolEnabled: pickBool(
      input.discoveryToolEnabled,
      fallback.discoveryToolEnabled,
      'config.discoveryToolEnabled',
      errors,
    ),
    autoBaseEnabled: pickBool(
      input.autoBaseEnabled,
      fallback.autoBaseEnabled,
      'config.autoBaseEnabled',
      errors,
    ),
    presetAwareEnabled: pickBool(
      input.presetAwareEnabled,
      fallback.presetAwareEnabled,
      'config.presetAwareEnabled',
      errors,
    ),
    presetToolsetBaseEnabled: pickBool(
      input.presetToolsetBaseEnabled,
      fallback.presetToolsetBaseEnabled,
      'config.presetToolsetBaseEnabled',
      errors,
    ),
    dynamicBaseEnabled: pickBool(
      input.dynamicBaseEnabled,
      fallback.dynamicBaseEnabled,
      'config.dynamicBaseEnabled',
      errors,
    ),
    promoteAfterCalls: num(
      'promoteAfterCalls',
      CONFIG_LIMITS.promoteAfterCalls.min,
      CONFIG_LIMITS.promoteAfterCalls.max,
    ),
    dynamicBudgetEnabled: pickBool(
      input.dynamicBudgetEnabled,
      fallback.dynamicBudgetEnabled,
      'config.dynamicBudgetEnabled',
      errors,
    ),
    dynamicBudgetReserveRatio: num(
      'dynamicBudgetReserveRatio',
      CONFIG_LIMITS.dynamicBudgetReserveRatio.min,
      CONFIG_LIMITS.dynamicBudgetReserveRatio.max,
      false,
    ),
    maxPoolTools: num(
      'maxPoolTools',
      CONFIG_LIMITS.maxPoolTools.min,
      CONFIG_LIMITS.maxPoolTools.max,
    ),
    baseTools,
    maxBaseTools: num(
      'maxBaseTools',
      CONFIG_LIMITS.maxBaseTools.min,
      CONFIG_LIMITS.maxBaseTools.max,
    ),
    allowEmptyBase: pickBool(
      input.allowEmptyBase,
      fallback.allowEmptyBase,
      'config.allowEmptyBase',
      errors,
    ),
    maxActiveTools: num(
      'maxActiveTools',
      CONFIG_LIMITS.maxActiveTools.min,
      CONFIG_LIMITS.maxActiveTools.max,
    ),
    maxActiveTokens: num(
      'maxActiveTokens',
      CONFIG_LIMITS.maxActiveTokens.min,
      CONFIG_LIMITS.maxActiveTokens.max,
    ),
    maxUnlockPerStep: num(
      'maxUnlockPerStep',
      CONFIG_LIMITS.maxUnlockPerStep.min,
      CONFIG_LIMITS.maxUnlockPerStep.max,
    ),
    tokenWarnRatio: num(
      'tokenWarnRatio',
      CONFIG_LIMITS.tokenWarnRatio.min,
      CONFIG_LIMITS.tokenWarnRatio.max,
      false,
    ),
    filterEnabled: pickBool(
      input.filterEnabled,
      fallback.filterEnabled,
      'config.filterEnabled',
      errors,
    ),
    filterMode: pickEnum(
      input.filterMode,
      fallback.filterMode,
      ['rules', 'rules+keywords'],
      'config.filterMode',
      errors,
    ),
    autoUnlock: pickBool(input.autoUnlock, fallback.autoUnlock, 'config.autoUnlock', errors),
    autoUnlockThreshold: num(
      'autoUnlockThreshold',
      CONFIG_LIMITS.autoUnlockThreshold.min,
      CONFIG_LIMITS.autoUnlockThreshold.max,
      false,
    ),
    unlockCooldownSteps: num(
      'unlockCooldownSteps',
      CONFIG_LIMITS.unlockCooldownSteps.min,
      CONFIG_LIMITS.unlockCooldownSteps.max,
    ),
    synonyms,
    toolKeywords,
    guardEnabled: pickBool(
      input.guardEnabled,
      fallback.guardEnabled,
      'config.guardEnabled',
      errors,
    ),
    fallbackGuard: pickEnum(
      input.fallbackGuard,
      fallback.fallbackGuard,
      ['pre-execute', 'none'],
      'config.fallbackGuard',
      errors,
    ),
    ptcPolicy: pickEnum(
      input.ptcPolicy,
      fallback.ptcPolicy,
      ['relax', 'ignore'],
      'config.ptcPolicy',
      errors,
    ),
    debounceMs: num('debounceMs', CONFIG_LIMITS.debounceMs.min, CONFIG_LIMITS.debounceMs.max),
    maxSessions: num('maxSessions', CONFIG_LIMITS.maxSessions.min, CONFIG_LIMITS.maxSessions.max),
    audit: {
      retentionDays: pickInt(
        auditIn.retentionDays,
        fallback.audit.retentionDays,
        CONFIG_LIMITS.audit.retentionDays.min,
        CONFIG_LIMITS.audit.retentionDays.max,
        'config.audit.retentionDays',
        errors,
      ),
      maxEntries: pickInt(
        auditIn.maxEntries,
        fallback.audit.maxEntries,
        CONFIG_LIMITS.audit.maxEntries.min,
        CONFIG_LIMITS.audit.maxEntries.max,
        'config.audit.maxEntries',
        errors,
      ),
      logToHost: pickBool(
        auditIn.logToHost,
        fallback.audit.logToHost,
        'config.audit.logToHost',
        errors,
      ),
    },
    metrics: {
      stepBufferSize: pickInt(
        metricsIn.stepBufferSize,
        fallback.metrics.stepBufferSize,
        CONFIG_LIMITS.metrics.stepBufferSize.min,
        CONFIG_LIMITS.metrics.stepBufferSize.max,
        'config.metrics.stepBufferSize',
        errors,
      ),
      churnWarnPer20Steps: pickInt(
        metricsIn.churnWarnPer20Steps,
        fallback.metrics.churnWarnPer20Steps,
        CONFIG_LIMITS.metrics.churnWarnPer20Steps.min,
        CONFIG_LIMITS.metrics.churnWarnPer20Steps.max,
        'config.metrics.churnWarnPer20Steps',
        errors,
      ),
    },
    statusToolEnabled: pickBool(
      input.statusToolEnabled,
      fallback.statusToolEnabled,
      'config.statusToolEnabled',
      errors,
    ),
    workspace: pickWorkspace(input.workspace, fallback.workspace, 'config.workspace', errors),
    persistence,
    bridge: pickBridge(input.bridge, fallback.bridge, 'config.bridge', errors),
  }

  return { ok: errors.length === 0, config, errors }
}

/** 将配置输出为可序列化的普通对象（用于 GET /config）。 */
export function exportConfig(config: Config): Record<string, unknown> {
  return JSON.parse(JSON.stringify(config)) as Record<string, unknown>
}
