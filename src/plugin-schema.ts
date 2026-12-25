/** v1.36：插件配置契约与 Schemastery Schema（从 index.ts 拆分，由 index.ts 重导出保持公开入口不变）。 */
import Schema from '@deepseek-ai/schemastery'
import type { Config as GatewayConfig } from './config.js'

/**
 * 单包插件根配置（与 Schemastery schema 同名；嵌套对象由 normalizeConfig 严格校验）。
 * 官方插件入口四件套之一：类型与 schema 值同时导出。
 */
export interface Config extends GatewayConfig {}

/** 插件配置 Schema（网关核心字段 + 内嵌 `bridge` 面板桥子树；深层对象由 normalizeConfig 严格校验）。 */
export const Config: Schema<Config> = Schema.object({
  enabled: Schema.boolean().default(true).description('是否启用工具网关'),
  mode: Schema.string()
    .default('scope-restrict')
    .description('scope-restrict | dispatch-proxy | observe-only'),
  failMode: Schema.string().default('open').description('异常降级：open 透传 / closed 拒绝'),
  unmanagedPolicy: Schema.string()
    .default('progressive')
    .description('未纳管工具策略 progressive | pass-through | deny'),
  admissionPolicy: Schema.string()
    .default('open')
    .description('准入策略 open（默认，激活不受工具数/token 限制）| legacy-cap（旧硬上限兼容）'),
  discoveryToolEnabled: Schema.boolean()
    .default(true)
    .description('progressive 模式下注册 gateway_tools 按需发现/激活入口'),
  autoBaseEnabled: Schema.boolean()
    .default(true)
    .description('progressive 模式下官方核心最小初始注入（open）；legacy-cap 保留旧只读自动常驻'),
  presetAwareEnabled: Schema.boolean()
    .default(true)
    .description('继承会话 Agent Preset 真实工具作用域配置最小工具集与发现范围'),
  presetToolsetBaseEnabled: Schema.boolean()
    .default(true)
    .description(
      'open 准入下把会话 Agent Preset 包含的官方工具集作为最小常驻集（其余工具保持动态方案）',
    ),
  dynamicBaseEnabled: Schema.boolean()
    .default(true)
    .description('legacy-cap 模式下会话调用频率晋升基础常驻集（open 无容量压力时不生效）'),
  promoteAfterCalls: Schema.number().default(3),
  dynamicBudgetEnabled: Schema.boolean()
    .default(true)
    .description('legacy-cap 模式下按基础集体量动态计算预算（open 仅作观测参考）'),
  dynamicBudgetReserveRatio: Schema.number().default(0.5),
  maxPoolTools: Schema.number()
    .default(0)
    .description('工具池软容量：0=不设上限（默认）；正数仅作软下限并自动扩容，永不截断'),
  baseTools: Schema.array(Schema.string()).default([]),
  maxBaseTools: Schema.number().default(24),
  allowEmptyBase: Schema.boolean().default(true),
  maxActiveTools: Schema.number().default(60),
  maxActiveTokens: Schema.number().default(12000),
  maxUnlockPerStep: Schema.number().default(3),
  tokenWarnRatio: Schema.number().default(0.8),
  filterEnabled: Schema.boolean().default(true),
  filterMode: Schema.string().default('rules+keywords'),
  autoUnlock: Schema.boolean().default(true),
  autoUnlockThreshold: Schema.number().default(0.75),
  unlockCooldownSteps: Schema.number().default(2),
  synonyms: Schema.any().description('标签同义词表'),
  toolKeywords: Schema.any().description('按工具名追加关键词'),
  guardEnabled: Schema.boolean().default(true),
  fallbackGuard: Schema.string().default('pre-execute'),
  ptcPolicy: Schema.string().default('relax'),
  debounceMs: Schema.number().default(200),
  maxSessions: Schema.number().default(64),
  audit: Schema.any().description('审计配置 { retentionDays, maxEntries, logToHost }'),
  metrics: Schema.any().description('指标配置 { stepBufferSize, churnWarnPer20Steps }'),
  statusToolEnabled: Schema.boolean().default(false),
  workspace: Schema.any().description('工作空间策略配置'),
  persistence: Schema.any().description(
    '持久化与缓存配置 { enabled, cacheEnabled, auditEnabled, sessionTtlHours, maxSessionSnapshots, flushDebounceMs }',
  ),
  bridge: Schema.object({
    enabled: Schema.boolean().default(true).description('是否挂载面板 HTTP 桥（需宿主 webServer）'),
    maxBodyBytes: Schema.number().default(262144).description('请求体上限（1024–4194304）'),
    timeoutMs: Schema.number().default(60000).description('单请求超时（100–120000）'),
    writeRatePerSec: Schema.number().default(10).description('写路由令牌桶速率'),
    writeRateBurst: Schema.number().default(20).description('写路由突发容量'),
    readRatePerSec: Schema.number().default(50).description('读路由令牌桶速率'),
    readRateBurst: Schema.number().default(100).description('读路由突发容量'),
  }).description('内嵌面板 HTTP 桥配置（单包统一配置面）'),
}) as unknown as Schema<Config>
