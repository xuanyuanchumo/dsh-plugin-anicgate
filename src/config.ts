import type { AdapterMode, AutoPullMode, UnmanagedPolicy } from './contracts.js'
import { BRIDGE_LIMITS, DEFAULT_BRIDGE_CONFIG, type BridgeConfig } from './bridge/config.js'
import { CONFIG_LIMITS } from './shared/limits.js'
import { TOOL_NAME_RE } from './shared/tool-name.js'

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

/** v1.25：本地持久化与缓存策略（统一落在 workspace.storeDir / <DSH_HOME>/tool-gateway）。 */
export interface PersistenceConfig {
  enabled: boolean
  cacheEnabled: boolean
  auditEnabled: boolean
  /** 会话快照保留时长（小时）；超时快照在加载/保存时清理。 */
  sessionTtlHours: number
  /** 磁盘保留的会话快照最大条数（按最近活动时间裁剪，不影响当前活跃会话）。 */
  maxSessionSnapshots: number
  /** 状态聚合写盘防抖（毫秒）；dispose 时强制 flush。 */
  flushDebounceMs: number
}

export interface Config {
  enabled: boolean
  mode: AdapterMode
  failMode: 'open' | 'closed'
  unmanagedPolicy: UnmanagedPolicy
  /** v1.24：准入策略；open 为默认（激活不受工具数/token 限制），legacy-cap 显式恢复旧硬上限。 */
  admissionPolicy?: 'open' | 'legacy-cap'
  /** v1.20：progressive 模式下启用轻量发现/激活入口工具 gateway_tools。 */
  discoveryToolEnabled: boolean
  /** v1.20：progressive 模式下当无显式 base 与 hint base 时自动常驻只读发现类核心工具。 */
  autoBaseEnabled: boolean
  /** v1.22：继承会话 Agent Preset 作用域，自动常驻与发现/激活只覆盖该会话真实可见工具。 */
  presetAwareEnabled: boolean
  /** v1.29：open 准入下把会话 Agent Preset 包含的官方工具集作为最小常驻集（其余工具保持动态发现/激活）。 */
  presetToolsetBaseEnabled: boolean
  /** v1.22：会话内调用频率达到 promoteAfterCalls 的工具自动晋升基础常驻集。 */
  dynamicBaseEnabled: boolean
  promoteAfterCalls: number
  /** v1.22：按当前基础集体量动态计算会话有效预算（受 maxActiveTools/maxActiveTokens 硬上限约束）。 */
  dynamicBudgetEnabled: boolean
  dynamicBudgetReserveRatio: number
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
  /** v1.25：持久化与缓存（会话快照 / 工具池元数据缓存 / 审计落盘）。 */
  persistence: PersistenceConfig
  /** 单包内置面板桥配置（仅宿主提供 webServer 时生效）。 */
  bridge: BridgeConfig
}

/** 内置中英同义词表（标签 → 同义词；每项最多 16 词；用于动态推断未纳管工具与消息打分）。 */
export const DEFAULT_SYNONYMS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  read: [
    '读',
    '读取',
    '查看',
    '浏览',
    '阅读',
    '打开',
    'read',
    'reads',
    'view',
    'open',
    'cat',
    'inspect',
  ],
  write: [
    '写',
    '写入',
    '编写',
    '修改',
    '编辑',
    '保存',
    '替换',
    'write',
    'edit',
    'modify',
    'save',
    'patch',
    'update',
  ],
  file: [
    '文件',
    '目录',
    '路径',
    '文件夹',
    'file',
    'files',
    'directory',
    'directories',
    'folder',
    'folders',
    'path',
    'paths',
  ],
  search: [
    '搜',
    '搜索',
    '查找',
    '检索',
    '匹配',
    'search',
    'searching',
    'find',
    'finds',
    'grep',
    'glob',
    'locate',
    'query',
  ],
  git: ['版本', '提交', '分支', '差异', 'git', 'commit', 'branch', 'diff', 'merge', 'rebase'],
  shell: [
    '终端',
    '命令',
    '执行',
    '运行',
    '脚本',
    'shell',
    'terminal',
    'command',
    'exec',
    'bash',
    'powershell',
    'pwsh',
    'script',
  ],
  web: [
    '网页',
    '网络',
    '联网',
    '抓取',
    '浏览',
    'web',
    'http',
    'https',
    'browser',
    'fetch',
    'url',
    'internet',
  ],
  env: [
    '环境',
    '变量',
    '配置',
    'env',
    'environment',
    'variable',
    'variables',
    'config',
    'configuration',
  ],
  test: [
    '测试',
    '用例',
    '校验',
    '验证',
    'test',
    'tests',
    'testing',
    'vitest',
    'jest',
    'spec',
    'check',
  ],
  build: ['构建', '打包', '编译', 'build', 'bundle', 'compile'],
  task: [
    '任务',
    '计划',
    '待办',
    '追踪',
    '目标',
    'task',
    'tasks',
    'todo',
    'plan',
    'goal',
    'job',
    'jobs',
  ],
  package: [
    '依赖',
    '包管理',
    '安装',
    'package',
    'install',
    'dependency',
    'dependencies',
    'deps',
    'pnpm',
    'npm',
    'yarn',
  ],
  agent: [
    '子代理',
    '代理',
    '智能体',
    '协作',
    '团队',
    'agent',
    'agents',
    'subagent',
    'delegate',
    'team',
    'worker',
    'fork',
  ],
  schedule: [
    '定时',
    '计划任务',
    '调度',
    '定时器',
    'schedule',
    'cron',
    'timer',
    'reminder',
    'remind',
  ],
  media: [
    '图片',
    '图像',
    '视频',
    '音频',
    '截图',
    '照片',
    'image',
    'images',
    'video',
    'audio',
    'screenshot',
    'photo',
    'picture',
    'media',
    'ocr',
  ],
  mcp: ['连接器', '服务', '集成', 'mcp', 'connector', 'server', 'integration'],
  skill: ['技能', '知识', '知识库', 'skill', 'skills', 'wiki', 'knowledge', 'documentation'],
  memory: ['记忆', '长期记忆', 'memory', 'remember', 'recall', 'preference', 'preferences'],
  weather: ['天气', '气温', '温度', '预报', 'weather', 'forecast', 'temperature', 'climate'],
  secret: [
    '凭证',
    '凭据',
    '密钥',
    '令牌',
    '密码',
    '保险库',
    'vault',
    'token',
    'tokens',
    'secret',
    'secrets',
    'credential',
    'credentials',
    'password',
  ],
  code: ['代码', '脚本', '程序', 'code', 'script', 'scripts', 'program', 'source', 'syntax'],
  research: [
    '研究',
    '论文',
    '学术',
    '文献',
    '调研',
    'research',
    'scholar',
    'paper',
    'papers',
    'academic',
  ],
  destructive: [
    '删除',
    '移除',
    '清空',
    '销毁',
    '重置',
    '覆盖',
    '卸载',
    '吊销',
    'delete',
    'remove',
    'destroy',
    'drop',
    'wipe',
    'truncate',
    'uninstall',
    'revoke',
  ],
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

/** v1.28：持久化配置范围统一来自 shared/limits.ts 的 CONFIG_LIMITS.persistence（单一事实来源）。 */
const PERSISTENCE_LIMITS = CONFIG_LIMITS.persistence

const DEFAULT_PERSISTENCE: PersistenceConfig = {
  enabled: true,
  cacheEnabled: true,
  auditEnabled: true,
  sessionTtlHours: 168,
  maxSessionSnapshots: 512,
  flushDebounceMs: 400,
}

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  mode: 'scope-restrict',
  failMode: 'open',
  unmanagedPolicy: 'progressive',
  admissionPolicy: 'open',
  discoveryToolEnabled: true,
  autoBaseEnabled: true,
  presetAwareEnabled: true,
  presetToolsetBaseEnabled: true,
  dynamicBaseEnabled: true,
  promoteAfterCalls: 3,
  dynamicBudgetEnabled: true,
  dynamicBudgetReserveRatio: 0.5,
  maxPoolTools: 0,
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
  persistence: DEFAULT_PERSISTENCE,
  bridge: DEFAULT_BRIDGE_CONFIG,
}

/** v1.24：默认开放准入；仅显式 legacy-cap 保留旧硬上限语义。 */
export function isOpenAdmission(cfg: Pick<Config, 'admissionPolicy'>): boolean {
  return cfg.admissionPolicy !== 'legacy-cap'
}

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
