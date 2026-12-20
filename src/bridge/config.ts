/** 面板 HTTP 桥配置：与网关核心配置同属单包根 Config 的 `bridge` 子树。 */
export interface BridgeConfig {
  enabled: boolean
  maxBodyBytes: number
  timeoutMs: number
  writeRatePerSec: number
  writeRateBurst: number
  readRatePerSec: number
  readRateBurst: number
}

export const DEFAULT_BRIDGE_CONFIG: BridgeConfig = {
  enabled: true,
  maxBodyBytes: 262144,
  timeoutMs: 60000,
  writeRatePerSec: 10,
  writeRateBurst: 20,
  readRatePerSec: 50,
  readRateBurst: 100,
}

export const BRIDGE_LIMITS = {
  maxBodyBytes: { min: 1024, max: 4 * 1024 * 1024 },
  timeoutMs: { min: 100, max: 120000 },
  writeRatePerSec: { min: 1, max: 1000 },
  writeRateBurst: { min: 1, max: 2000 },
  readRatePerSec: { min: 1, max: 1000 },
  readRateBurst: { min: 1, max: 2000 },
} as const

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.floor(n)))
}

/** 配置归一化与边界钳制（用于运行时动态配置与防御性读取，不可信输入）。 */
export function normalizeBridgeConfig(raw: unknown): BridgeConfig {
  const rec =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  return {
    enabled: rec.enabled === undefined ? DEFAULT_BRIDGE_CONFIG.enabled : rec.enabled !== false,
    maxBodyBytes: clampInt(
      rec.maxBodyBytes,
      DEFAULT_BRIDGE_CONFIG.maxBodyBytes,
      BRIDGE_LIMITS.maxBodyBytes.min,
      BRIDGE_LIMITS.maxBodyBytes.max,
    ),
    timeoutMs: clampInt(
      rec.timeoutMs,
      DEFAULT_BRIDGE_CONFIG.timeoutMs,
      BRIDGE_LIMITS.timeoutMs.min,
      BRIDGE_LIMITS.timeoutMs.max,
    ),
    writeRatePerSec: clampInt(
      rec.writeRatePerSec,
      DEFAULT_BRIDGE_CONFIG.writeRatePerSec,
      BRIDGE_LIMITS.writeRatePerSec.min,
      BRIDGE_LIMITS.writeRatePerSec.max,
    ),
    writeRateBurst: clampInt(
      rec.writeRateBurst,
      DEFAULT_BRIDGE_CONFIG.writeRateBurst,
      BRIDGE_LIMITS.writeRateBurst.min,
      BRIDGE_LIMITS.writeRateBurst.max,
    ),
    readRatePerSec: clampInt(
      rec.readRatePerSec,
      DEFAULT_BRIDGE_CONFIG.readRatePerSec,
      BRIDGE_LIMITS.readRatePerSec.min,
      BRIDGE_LIMITS.readRatePerSec.max,
    ),
    readRateBurst: clampInt(
      rec.readRateBurst,
      DEFAULT_BRIDGE_CONFIG.readRateBurst,
      BRIDGE_LIMITS.readRateBurst.min,
      BRIDGE_LIMITS.readRateBurst.max,
    ),
  }
}
