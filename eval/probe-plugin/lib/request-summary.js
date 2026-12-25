// eval/probe-plugin/lib/request-summary.js — 评估探针的纯函数辅助：token 估算、稳定序列化与请求摘要
import { createHash } from 'node:crypto'
import process from 'node:process'

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/gu

/** Same token estimator formula as the gateway (03 §5.1): ceil(CJK + other / 3.5). */
export function estimateTokens(text) {
  const cjk = (text.match(CJK_RE) ?? []).length
  const other = text.length - cjk
  return Math.ceil(cjk + other / 3.5)
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

export function hashText(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 32)
}

export function textOf(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
}

/**
 * The DSH host may issue auxiliary model calls on the same provider/session
 * (for example automatic session titles). Primary agent steps are the only
 * requests with a rendered system message plus at least one user/tool message
 * and no auxiliary purpose marker.
 */
export function isPrimaryRequest(options) {
  if (options?.purpose !== undefined && options?.purpose !== null) return false
  const messages = Array.isArray(options?.messages) ? options.messages : []
  return (
    messages.some((m) => m?.role === 'system') &&
    messages.some((m) => m?.role === 'user' || m?.role === 'tool')
  )
}

export function extractToolResults(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => message && message.role === 'tool')
    .map((message) => ({
      toolCallId: String(message.toolCallId ?? ''),
      isError: message.isError === true,
      text: textOf(message.content).slice(0, 4000),
    }))
}

export function canonicalTool(tool) {
  return stableStringify({
    name: tool?.name ?? '',
    description: tool?.description ?? '',
    parameters: tool?.parameters ?? {},
    deferLoading: tool?.deferLoading === true,
  })
}

export function summarizeRequest(options) {
  const tools = Array.isArray(options?.tools) ? options.tools : []
  const sortedTools = [...tools].sort((a, b) =>
    String(a?.name ?? '').localeCompare(String(b?.name ?? '')),
  )
  const toolNames = sortedTools.map((tool) => String(tool?.name ?? ''))
  const messages = Array.isArray(options?.messages) ? options.messages : []
  const systemMessageChars = messages
    .filter((message) => message && message.role === 'system')
    .reduce((sum, message) => sum + textOf(message.content).length, 0)
  const toolSchemaJson = JSON.stringify(sortedTools)
  const nonToolJson = JSON.stringify({
    system: options?.system ?? null,
    messages: messages.map((message) => ({
      role: message?.role,
      content: message?.content ?? [],
      isError: message?.isError === true,
    })),
  })
  const fullRequestJson = JSON.stringify({
    system: options?.system ?? null,
    messages: messages.map((message) => ({
      role: message?.role,
      content: message?.content ?? [],
      isError: message?.isError === true,
    })),
    tools: sortedTools,
    toolHistory: options?.toolHistory ?? null,
  })
  const toolHistory = options?.toolHistory
  return {
    capturedAt: new Date().toISOString(),
    sessionId: options?.sessionId === undefined ? null : String(options.sessionId),
    purpose: options?.purpose === undefined ? null : String(options.purpose),
    toolCount: sortedTools.length,
    toolNames,
    hasGatewayTools: toolNames.includes('gateway_tools'),
    hasGatewayStatus: toolNames.includes('gateway_status'),
    hasEcho: toolNames.includes('anic_eval_echo'),
    toolsFingerprint: hashText(sortedTools.map(canonicalTool).join('\n')),
    toolSchemaChars: toolSchemaJson.length,
    toolSchemaBytes: Buffer.byteLength(toolSchemaJson),
    toolTokensHeuristic: estimateTokens(toolSchemaJson),
    nonToolChars: nonToolJson.length,
    nonToolTokensHeuristic: estimateTokens(nonToolJson),
    requestChars: fullRequestJson.length,
    requestTokensHeuristic: estimateTokens(fullRequestJson),
    messageCount: messages.length,
    messageRoles: messages.map((message) => String(message?.role ?? '')),
    systemMessageChars,
    systemPresent: typeof options?.system === 'string' && options.system.length > 0,
    toolHistoryCount: Array.isArray(toolHistory?.tools) ? toolHistory.tools.length : null,
    toolHistoryUpdateCount: Array.isArray(toolHistory?.updates) ? toolHistory.updates.length : null,
    toolResults: extractToolResults(messages),
    tools: sortedTools,
  }
}

export function memorySnapshot() {
  const usage = process.memoryUsage()
  return {
    rss: usage.rss,
    heapUsed: usage.heapUsed,
    heapTotal: usage.heapTotal,
    external: usage.external,
    arrayBuffers: usage.arrayBuffers,
  }
}