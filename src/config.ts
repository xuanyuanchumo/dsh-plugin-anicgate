import type { AdapterMode, AutoPullMode } from './contracts.js'
import { BRIDGE_LIMITS, DEFAULT_BRIDGE_CONFIG, type BridgeConfig } from './bridge/config.js'
import { CONFIG_LIMITS } from './shared/limits.js'

export interface WorkspaceConfig {
  enabled: boolean
  matchMode: 'exact' | 'nearest-ancestor'
  storeDir: string
  maxWorkspaces: number
  maxPinnedTools: number
  maxDeniedTools: number
  applyMode: 'next-session' | 'immediate'
  autoPull: {
    mode: AutoPullMode
    minCalls: number
    minSessions: number
    windowDays: number
    cooldownDays: number
    maxPerWeek: number
    idleDemoteDays: number
  }
}

export interface Config {
  enabled: boolean
  mode: AdapterMode
  failMode: 'open' | 'closed'
  unmanagedPolicy: 'pass-through' | 'deny'
  maxPoolTools: number
  baseTools: string[]
  maxBaseTools: number
  allowEmptyBase: boolean
  maxActiveTools: number
  maxActiveTokens: number
  maxUnlockPerStep: number
  tokenWarnRatio: number
  filterEnabled: boolean
  filterMode: 'rules' | 'rules+keywords'
  autoUnlock: boolean
  autoUnlockThreshold: number
  unlockCooldownSteps: number
  synonyms: Record<string, string[]>
  toolKeywords: Record<string, string[]>
  guardEnabled: boolean
  fallbackGuard: 'pre-execute' | 'none'
  ptcPolicy: 'relax' | 'ignore'
  debounceMs: number
  maxSessions: number
  audit: { retentionDays: number; maxEntries: number; logToHost: boolean }
  metrics: { stepBufferSize: number; churnWarnPer20Steps: number }
  statusToolEnabled: boolean
  workspace: WorkspaceConfig
  /** 单包内置面板桥配置（仅宿主提供 webServer 时生效）。 */
  bridge: BridgeConfig
}

/** 内置中英同义词表（标签 → 同义词）。 */
export const DEFAULT_SYNONYMS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  read: ['读取', '查看', '阅读', '打开', 'read', 'view', 'open', 'cat'],
  write: ['写入', '修改', '编辑', '保存', 'write', 'edit', 'modify', 'save'],
  file: ['文件', '目录', '路径', 'file', 'directory', 'folder', 'path'],
  search: ['搜索', '查找', '检索', 'search', 'find', 'grep'],
  git: ['版本', '提交', '分支', 'git', 'commit', 'branch', 'diff'],
  shell: ['终端', '命令', '执行', 'shell', 'terminal', 'command', 'exec'],
  web: ['网页', '网络', '浏览', 'web', 'http', 'browser', 'fetch', 'url'],
  env: ['环境', '变量', '配置', 'env', 'environment', 'variable', 'config'],
  test: ['测试', '用例', 'test', 'tests', 'vitest', 'jest'],
  build: ['构建', '打包', '编译', 'build', 'bundle', 'compile'],
  task: ['任务', '计划', '待办', 'task', 'todo', 'plan'],
  package: ['依赖', '包管理', '安装', 'package', 'install', 'dependency', 'pnpm', 'npm'],
})

const DEFAULT_WORKSPACE: WorkspaceConfig = {
  enabled: true,
  matchMode: 'exact',
  storeDir: '',
  maxWorkspaces: 64,
  maxPinnedTools: 32,
  maxDeniedTools: 256,
  applyMode: 'next-session',
  autoPull: {
    mode: 'suggest',
    minCalls: 3,
    minSessions: 2,
    windowDays: 14,
    cooldownDays: 7,
    maxPerWeek: 3,
    idleDemoteDays: 0,
  },
}

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  mode: 'scope-restrict',
  failMode: 'open',
  unmanagedPolicy: 'pass-through',
  maxPoolTools: 500,
  baseTools: [],
  maxBaseTools: 24,
  allowEmptyBase: true,
  maxActiveTools: 60,
  maxActiveTokens: 12000,
  maxUnlockPerStep: 3,
  tokenWarnRatio: 0.8,
  filterEnabled: true,
  filterMode: 'rules+keywords',
  autoUnlock: true,
  autoUnlockThreshold: 0.75,
  unlockCooldownSteps: 2,
  synonyms: DEFAULT_SYNONYMS as Record<string, string[]>,
  toolKeywords: {},
  guardEnabled: true,
  fallbackGuard: 'pre-execute',
  ptcPolicy: 'relax',
  debounceMs: 200,
  maxSessions: 64,
  audit: { retentionDays: 7, maxEntries: 10000, logToHost: false },
  metrics: { stepBufferSize: 1000, churnWarnPer20Steps: 6 },
  statusToolEnabled: false,
  workspace: DEFAULT_WORKSPACE,
  bridge: DEFAULT_BRIDGE_CONFIG,
}

const TOOL_NAME_RE = /^[a-z][a-z0-9_.-]{0,63}$/

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function checkKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  errors: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      errors.push(`${path}: forbidden key`)
      continue
    }
    if (!allowed.includes(key)) errors.push(`${path}.${key}: unknown field`)
  }
}

function pickBool(v: unknown, fb: boolean, path: string, errors: string[]): boolean {
  if (v === undefined) return fb
  if (typeof v !== 'boolean') {
    errors.push(`${path}: expected boolean`)
    return fb
  }
  return v
}

function pickInt(
  v: unknown,
  fb: number,
  min: number,
  max: number,
  path: string,
  errors: string[],
): number {
  if (v === undefined) return fb
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    errors.push(`${path}: out of range`)
    return fb
  }
  return v
}

function pickEnum<T extends string>(
  v: unknown,
  fb: T,
  allowed: readonly T[],
  path: string,
  errors: string[],
): T {
  if (v === undefined) return fb
  if (typeof v !== 'string' || !allowed.includes(v as T)) {
    errors.push(`${path}: invalid value`)
    return fb
  }
  return v as T
}

function pickStringArray(
  v: unknown,
  fb: string[],
  path: string,
  errors: string[],
  max?: number,
  pattern?: RegExp,
): string[] {
  if (v === undefined) return fb
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
    errors.push(`${path}: expected string array`)
    return fb
  }
  let bad = false
  if (max !== undefined && v.length > max) {
    errors.push(`${path}: too many items`)
    bad = true
  }
  if (pattern && v.some((x) => !pattern.test(x as string))) {
    errors.push(`${path}: invalid item`)
    bad = true
  }
  // 校验失败时回退基线（调用方通常已拒绝，但构造期初始配置仍须保持安全默认值）
  return bad ? fb : (v as string[])
}

function pickKeywordMap(
  v: unknown,
  fb: Record<string, string[]>,
  path: string,
  errors: string[],
  maxKeys: number,
  maxWords: number,
  keyPattern?: RegExp,
  minWordLen = 1,
  wordPattern?: RegExp,
): Record<string, string[]> {
  if (v === undefined) return fb
  if (!isRecord(v)) {
    errors.push(`${path}: expected object`)
    return fb
  }
  const out: Record<string, string[]> = {}
  const keys = Object.keys(v)
  let hadError = false
  if (keys.length > maxKeys) {
    errors.push(`${path}: too many keys`)
    hadError = true
  }
  for (const key of keys.slice(0, maxKeys)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      errors.push(`${path}: forbidden key`)
      hadError = true
      continue
    }
    if (keyPattern && !keyPattern.test(key)) {
      errors.push(`${path}.${key.slice(0, 64)}: invalid key`)
      hadError = true
      continue
    }
    const list = v[key]
    if (!Array.isArray(list) || list.some((x) => typeof x !== 'string')) {
      errors.push(`${path}.${key}: expected string array`)
      hadError = true
      continue
    }
    // v1.12：超长词表必须报错而非静默截断；词长与键格式与契约上限一致
    if (list.length > maxWords) {
      errors.push(`${path}.${key}: too many words`)
      hadError = true
      continue
    }
    const words = list as string[]
    if (
      words.some(
        (w) =>
          w.length < minWordLen ||
          w.length > 24 ||
          // eslint-disable-next-line no-control-regex
          /[\u0000-\u001f\u007f]/.test(w) ||
          (wordPattern && !wordPattern.test(w)),
      )
    ) {
      errors.push(`${path}.${key}: invalid word`)
      hadError = true
      continue
    }
    out[key] = words
  }
  return hadError ? fb : out
}

function pickWorkspace(
  v: unknown,
  fb: WorkspaceConfig,
  path: string,
  errors: string[],
): WorkspaceConfig {
  if (v === undefined) return fb
  if (!isRecord(v)) {
    errors.push(`${path}: expected object`)
    return fb
  }
  checkKeys(
    v,
    [
      'enabled',
      'matchMode',
      'storeDir',
      'maxWorkspaces',
      'maxPinnedTools',
      'maxDeniedTools',
      'applyMode',
      'autoPull',
    ],
    path,
    errors,
  )
  let storeDir = fb.storeDir
  if (v.storeDir !== undefined) {
    if (
      typeof v.storeDir !== 'string' ||
      v.storeDir.length > 512 ||
      // eslint-disable-next-line no-control-regex
      /[\u0000-\u001f\u007f]/.test(v.storeDir)
    )
      errors.push(`${path}.storeDir: invalid`)
    else storeDir = v.storeDir
  }
  const ap = isRecord(v.autoPull) ? v.autoPull : {}
  if (v.autoPull !== undefined && !isRecord(v.autoPull))
    errors.push(`${path}.autoPull: expected object`)
  checkKeys(
    ap,
    [
      'mode',
      'minCalls',
      'minSessions',
      'windowDays',
      'cooldownDays',
      'maxPerWeek',
      'idleDemoteDays',
    ],
    `${path}.autoPull`,
    errors,
  )
  let idleDemoteDays = fb.autoPull.idleDemoteDays
  const idleRange = CONFIG_LIMITS.workspace.autoPull.idleDemoteDays
  if (ap.idleDemoteDays !== undefined) {
    if (
      ap.idleDemoteDays === 0 ||
      (typeof ap.idleDemoteDays === 'number' &&
        Number.isInteger(ap.idleDemoteDays) &&
        ap.idleDemoteDays >= idleRange.minPositive &&
        ap.idleDemoteDays <= idleRange.max)
    ) {
      idleDemoteDays = ap.idleDemoteDays
    } else errors.push(`${path}.autoPull.idleDemoteDays: out of range`)
  }
  return {
    enabled: pickBool(v.enabled, fb.enabled, `${path}.enabled`, errors),
    matchMode: pickEnum(
      v.matchMode,
      fb.matchMode,
      ['exact', 'nearest-ancestor'],
      `${path}.matchMode`,
      errors,
    ),
    storeDir,
    maxWorkspaces: pickInt(
      v.maxWorkspaces,
      fb.maxWorkspaces,
      CONFIG_LIMITS.workspace.maxWorkspaces.min,
      CONFIG_LIMITS.workspace.maxWorkspaces.max,
      `${path}.maxWorkspaces`,
      errors,
    ),
    maxPinnedTools: pickInt(
      v.maxPinnedTools,
      fb.maxPinnedTools,
      CONFIG_LIMITS.workspace.maxPinnedTools.min,
      CONFIG_LIMITS.workspace.maxPinnedTools.max,
      `${path}.maxPinnedTools`,
      errors,
    ),
    maxDeniedTools: pickInt(
      v.maxDeniedTools,
      fb.maxDeniedTools,
      CONFIG_LIMITS.workspace.maxDeniedTools.min,
      CONFIG_LIMITS.workspace.maxDeniedTools.max,
      `${path}.maxDeniedTools`,
      errors,
    ),
    applyMode: pickEnum(
      v.applyMode,
      fb.applyMode,
      ['next-session', 'immediate'],
      `${path}.applyMode`,
      errors,
    ),
    autoPull: {
      mode: pickEnum(
        ap.mode,
        fb.autoPull.mode,
        ['off', 'suggest', 'auto'],
        `${path}.autoPull.mode`,
        errors,
      ),
      minCalls: pickInt(
        ap.minCalls,
        fb.autoPull.minCalls,
        CONFIG_LIMITS.workspace.autoPull.minCalls.min,
        CONFIG_LIMITS.workspace.autoPull.minCalls.max,
        `${path}.autoPull.minCalls`,
        errors,
      ),
      minSessions: pickInt(
        ap.minSessions,
        fb.autoPull.minSessions,
        CONFIG_LIMITS.workspace.autoPull.minSessions.min,
        CONFIG_LIMITS.workspace.autoPull.minSessions.max,
        `${path}.autoPull.minSessions`,
        errors,
      ),
      windowDays: pickInt(
        ap.windowDays,
        fb.autoPull.windowDays,
        CONFIG_LIMITS.workspace.autoPull.windowDays.min,
        CONFIG_LIMITS.workspace.autoPull.windowDays.max,
        `${path}.autoPull.windowDays`,
        errors,
      ),
      cooldownDays: pickInt(
        ap.cooldownDays,
        fb.autoPull.cooldownDays,
        CONFIG_LIMITS.workspace.autoPull.cooldownDays.min,
        CONFIG_LIMITS.workspace.autoPull.cooldownDays.max,
        `${path}.autoPull.cooldownDays`,
        errors,
      ),
      maxPerWeek: pickInt(
        ap.maxPerWeek,
        fb.autoPull.maxPerWeek,
        CONFIG_LIMITS.workspace.autoPull.maxPerWeek.min,
        CONFIG_LIMITS.workspace.autoPull.maxPerWeek.max,
        `${path}.autoPull.maxPerWeek`,
        errors,
      ),
      idleDemoteDays,
    },
  }
}

function pickBridge(
  raw: unknown,
  fallback: BridgeConfig | undefined,
  path: string,
  errors: string[],
): BridgeConfig {
  const fb = fallback ?? DEFAULT_BRIDGE_CONFIG
  if (raw === undefined) return { ...fb }
  if (!isRecord(raw)) {
    errors.push(`${path}: expected object`)
    return { ...fb }
  }
  checkKeys(
    raw,
    [
      'enabled',
      'maxBodyBytes',
      'timeoutMs',
      'writeRatePerSec',
      'writeRateBurst',
      'readRatePerSec',
      'readRateBurst',
    ],
    path,
    errors,
  )
  return {
    enabled: pickBool(raw.enabled, fb.enabled, `${path}.enabled`, errors),
    maxBodyBytes: pickInt(
      raw.maxBodyBytes,
      fb.maxBodyBytes,
      BRIDGE_LIMITS.maxBodyBytes.min,
      BRIDGE_LIMITS.maxBodyBytes.max,
      `${path}.maxBodyBytes`,
      errors,
    ),
    timeoutMs: pickInt(
      raw.timeoutMs,
      fb.timeoutMs,
      BRIDGE_LIMITS.timeoutMs.min,
      BRIDGE_LIMITS.timeoutMs.max,
      `${path}.timeoutMs`,
      errors,
    ),
    writeRatePerSec: pickInt(
      raw.writeRatePerSec,
      fb.writeRatePerSec,
      BRIDGE_LIMITS.writeRatePerSec.min,
      BRIDGE_LIMITS.writeRatePerSec.max,
      `${path}.writeRatePerSec`,
      errors,
    ),
    writeRateBurst: pickInt(
      raw.writeRateBurst,
      fb.writeRateBurst,
      BRIDGE_LIMITS.writeRateBurst.min,
      BRIDGE_LIMITS.writeRateBurst.max,
      `${path}.writeRateBurst`,
      errors,
    ),
    readRatePerSec: pickInt(
      raw.readRatePerSec,
      fb.readRatePerSec,
      BRIDGE_LIMITS.readRatePerSec.min,
      BRIDGE_LIMITS.readRatePerSec.max,
      `${path}.readRatePerSec`,
      errors,
    ),
    readRateBurst: pickInt(
      raw.readRateBurst,
      fb.readRateBurst,
      BRIDGE_LIMITS.readRateBurst.min,
      BRIDGE_LIMITS.readRateBurst.max,
      `${path}.readRateBurst`,
      errors,
    ),
  }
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
      ['pass-through', 'deny'],
      'config.unmanagedPolicy',
      errors,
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
    bridge: pickBridge(input.bridge, fallback.bridge, 'config.bridge', errors),
  }

  return { ok: errors.length === 0, config, errors }
}

/** 将配置输出为可序列化的普通对象（用于 GET /config）。 */
export function exportConfig(config: Config): Record<string, unknown> {
  return JSON.parse(JSON.stringify(config)) as Record<string, unknown>
}
