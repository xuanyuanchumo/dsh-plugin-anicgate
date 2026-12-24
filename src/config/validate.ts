/**
 * v1.33：配置字段校验/拾取纯域（从 config.ts 拆分）。
 * 承载白名单键检查（拒绝 __proto__/constructor/prototype 与未知字段）、基础类型拾取器、
 * workspace 与 bridge 分节校验；不读取热更新/持久化状态，不访问宿主。
 */
import { BRIDGE_LIMITS, DEFAULT_BRIDGE_CONFIG, type BridgeConfig } from '../bridge/config.js'
import { CONFIG_LIMITS } from '../shared/limits.js'
import type { WorkspaceConfig } from './types.js'

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function checkKeys(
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

export function pickBool(v: unknown, fb: boolean, path: string, errors: string[]): boolean {
  if (v === undefined) return fb
  if (typeof v !== 'boolean') {
    errors.push(`${path}: expected boolean`)
    return fb
  }
  return v
}

export function pickInt(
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

export function pickEnum<T extends string>(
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

export function pickStringArray(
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

export function pickKeywordMap(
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

export function pickWorkspace(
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

export function pickBridge(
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
