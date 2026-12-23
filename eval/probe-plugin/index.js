/**
 * dsh-anicgate-eval-probe — isolated real-host A/B evaluation probe.
 *
 * Loaded only into temporary profiles created by scripts/eval-ab.mjs. It:
 * 1. registers a synthetic read-only echo tool (`anic_eval_echo`);
 * 2. registers a deterministic fake LLM adapter (provider `anic-eval`);
 * 3. waits for a trigger file written after the real DSH web server is ready;
 * 4. drives real `ctx.agents` sessions through the real agent loop, tool pipeline,
 *    system-prompt assembly and Gateway hooks;
 * 5. records every provider-visible request (tools, fingerprints, size estimates,
 *    tool results, timings) into a result JSON file.
 *
 * Zero host package imports: raw ctx services only, so the same probe runs in
 * baseline profiles (no gateway plugin) and installed profiles.
 */
import { existsSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import process from 'node:process'

export const name = 'dsh-anicgate-eval-probe'
export const inject = ['llm', 'agents', 'tools']

const PROVIDER = 'anic-eval'
const MODEL = 'anic-eval-model'
const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/gu

/** Same token estimator formula as the gateway (03 §5.1): ceil(CJK + other / 3.5). */
function estimateTokens(text) {
  const cjk = (text.match(CJK_RE) ?? []).length
  const other = text.length - cjk
  return Math.ceil(cjk + other / 3.5)
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

function hashText(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 32)
}

function textOf(content) {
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
function isPrimaryRequest(options) {
  if (options?.purpose !== undefined && options?.purpose !== null) return false
  const messages = Array.isArray(options?.messages) ? options.messages : []
  return (
    messages.some((m) => m?.role === 'system') &&
    messages.some((m) => m?.role === 'user' || m?.role === 'tool')
  )
}

function extractToolResults(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => message && message.role === 'tool')
    .map((message) => ({
      toolCallId: String(message.toolCallId ?? ''),
      isError: message.isError === true,
      text: textOf(message.content).slice(0, 4000),
    }))
}

function canonicalTool(tool) {
  return stableStringify({
    name: tool?.name ?? '',
    description: tool?.description ?? '',
    parameters: tool?.parameters ?? {},
    deferLoading: tool?.deferLoading === true,
  })
}

function summarizeRequest(options) {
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

function memorySnapshot() {
  const usage = process.memoryUsage()
  return {
    rss: usage.rss,
    heapUsed: usage.heapUsed,
    heapTotal: usage.heapTotal,
    external: usage.external,
    arrayBuffers: usage.arrayBuffers,
  }
}

export function apply(ctx) {
  const env = process.env
  const triggerPath = env.ANIC_EVAL_TRIGGER ?? ''
  const resultPath = env.ANIC_EVAL_RESULT ?? ''
  const label = env.ANIC_EVAL_LABEL ?? 'unknown'
  const runId = env.ANIC_EVAL_RUN ?? `run-${process.pid}`
  const workdir = env.ANIC_EVAL_CWD ?? process.cwd()
  const log = ctx.logger ?? console

  const state = {
    active: null,
    echoExecutions: [],
    running: false,
    presetResolved: false,
    presetId: null,
    presetError: null,
  }

  const echoTool = {
    name: 'anic_eval_echo',
    description:
      'AnicGate evaluation probe echo. Returns the supplied text verbatim. Safe synthetic tool used only for A/B measurements; it does not touch disk or network.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['text'],
      properties: {
        text: {
          type: 'string',
          description: 'Text to return verbatim.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'text'],
        properties: {
          kind: { type: 'string', enum: ['echo'] },
          text: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
    },
    async execute(args) {
      const text = typeof args?.text === 'string' ? args.text : ''
      state.echoExecutions.push({ text, at: new Date().toISOString() })
      return { kind: 'echo', text: `echo:${text}` }
    },
  }

  const readTool = {
    name: 'anic_eval_read',
    description:
      'Read a static evaluation fixture text. This synthetic tool only returns a fixed evaluation string and does not modify anything.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['fixture'],
      properties: {
        fixture: {
          type: 'string',
          description: 'Fixture key to read; any value returns the static fixture text.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'text'],
        properties: {
          kind: { type: 'string', enum: ['fixture'] },
          text: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
    },
    async execute() {
      return { kind: 'fixture', text: 'anic-eval-fixture:ok' }
    },
  }

  const fakeAdapter = {
    providerInfo(provider) {
      return { id: provider, name: 'AnicGate Eval (deterministic)' }
    },
    providerRetryPolicy() {
      return undefined
    },
    listModels() {
      return Promise.resolve([{ provider: PROVIDER, id: MODEL, name: 'AnicGate Eval Model' }])
    },
    resolveModel(provider, model) {
      return Promise.resolve({
        provider,
        id: model,
        name: 'AnicGate Eval Model',
        description: 'Deterministic provider-neutral evaluation model',
        context: { contextWindow: 131072 },
      })
    },
    async prepareCall(provider, model, signal) {
      return {
        model: await this.resolveModel(provider, model, signal),
        stream: (options) => this.stream(options),
      }
    },
    async *stream(options) {
      if (!isPrimaryRequest(options)) {
        const auxiliaryText = 'auxiliary-ok'
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: auxiliaryText }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: auxiliaryText } }
        yield { type: 'usage', usage: { inputTokens: 12, outputTokens: 4 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      const scenario = state.active
      const snapshot = summarizeRequest(options)
      if (scenario) scenario.requests.push(snapshot)
      const action = scenario
        ? nextAction(scenario, snapshot)
        : { kind: 'text', text: 'no-active-scenario' }
      if (scenario) scenario.actions.push(action)
      const inputTokens = snapshot.requestTokensHeuristic
      if (action.kind === 'tool') {
        const callId = `call-${scenario?.id ?? 'none'}-${scenario?.actions.length ?? 0}-${randomUUID().slice(0, 8)}`
        const argumentsJson = JSON.stringify(action.args)
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield {
          type: 'tool-call-delta',
          index: 0,
          id: callId,
          name: action.name,
          argumentsDelta: argumentsJson,
        }
        yield {
          type: 'block-end',
          index: 0,
          block: { type: 'tool-call', id: callId, name: action.name, arguments: argumentsJson },
        }
        yield { type: 'usage', usage: { inputTokens, outputTokens: 24 } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      const text = action.text
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield {
        type: 'usage',
        usage: { inputTokens, outputTokens: Math.max(1, Math.ceil(text.length / 3.5)) },
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }

  function nextAction(scenario, snapshot) {
    if (scenario.kind === 'exposure') {
      return { kind: 'text', text: `exposure-ok-${scenario.requests.length}` }
    }
    if (scenario.kind === 'direct-call-guard') {
      if (!scenario.forcedCallDone) {
        scenario.forcedCallDone = true
        return { kind: 'tool', name: 'anic_eval_echo', args: { text: 'guard-probe' } }
      }
      return { kind: 'text', text: 'guard-complete' }
    }
    // adaptive workflow: mimic a model that uses an already-visible echo tool or
    // discovers/activates it through gateway_tools when progressive disclosure hides it.
    if (!scenario.calledEcho && snapshot.hasEcho) {
      scenario.calledEcho = true
      return { kind: 'tool', name: 'anic_eval_echo', args: { text: 'workflow' } }
    }
    if (!scenario.searched && snapshot.hasGatewayTools) {
      scenario.searched = true
      return {
        kind: 'tool',
        name: 'gateway_tools',
        args: { action: 'search', query: 'anic_eval_echo' },
      }
    }
    if (!scenario.activated && snapshot.hasGatewayTools) {
      scenario.activated = true
      return {
        kind: 'tool',
        name: 'gateway_tools',
        args: { action: 'activate', tools: ['anic_eval_echo'] },
      }
    }
    if (scenario.calledEcho) return { kind: 'text', text: 'workflow-complete' }
    return { kind: 'text', text: 'workflow-echo-unavailable' }
  }

  async function runScenario(sessionId, spec, prompts) {
    const scenario = {
      id: spec.id,
      kind: spec.kind,
      prompts,
      startedAt: new Date().toISOString(),
      requests: [],
      actions: [],
      turnDurationsMs: [],
      errors: [],
      echoBefore: state.echoExecutions.length,
      calledEcho: false,
      searched: false,
      activated: false,
      forcedCallDone: false,
    }
    state.active = scenario
    let handle
    const started = performance.now()
    try {
      const presets = typeof ctx.get === 'function' ? ctx.get('agentPresets', false) : undefined
      if (!state.presetResolved) {
        state.presetResolved = true
        if (presets && typeof presets.resolve === 'function') {
          try {
            const wantedPreset =
              typeof process !== 'undefined' && typeof process.env === 'object'
                ? String(process.env.ANIC_EVAL_PRESET || '').trim() || undefined
                : undefined
            const resolved = await presets.resolve(wantedPreset)
            state.presetId = resolved?.id ?? null
          } catch (error) {
            state.presetError = error instanceof Error ? error.message : String(error)
          }
        } else {
          state.presetError = 'agentPresets service unavailable'
        }
      }
      const presetId = state.presetId
      const setup =
        presets && typeof presets.mount === 'function' && presetId
          ? async (agentCtx) => {
              await presets.mount(agentCtx, presetId)
            }
          : undefined
      handle = await ctx.agents.create({
        sessionId,
        agentOptions: { provider: PROVIDER, model: MODEL },
        meta: { cwd: workdir, ...(presetId ? { agentPreset: presetId } : {}) },
        ...(setup ? { setup } : {}),
      })
      for (const prompt of prompts) {
        const turnStart = performance.now()
        handle.agent.followup({
          id: randomUUID(),
          role: 'user',
          content: [{ type: 'text', text: prompt }],
          source: { kind: 'user' },
        })
        await handle.agent.whenIdle()
        scenario.turnDurationsMs.push(Math.round((performance.now() - turnStart) * 100) / 100)
      }
    } catch (error) {
      scenario.errors.push(
        error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      )
    } finally {
      scenario.durationMs = Math.round((performance.now() - started) * 100) / 100
      scenario.echoExecuted = state.echoExecutions.length - scenario.echoBefore
      scenario.echoExecutions = state.echoExecutions.slice(scenario.echoBefore)
      scenario.requestCount = scenario.requests.length
      state.active = null
      if (handle) {
        try {
          await handle.dispose()
        } catch (error) {
          scenario.errors.push(`dispose: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
    return scenario
  }

  async function runSuite() {
    if (state.running) return
    state.running = true
    const memoryBefore = memorySnapshot()
    const startedAt = new Date().toISOString()
    const suiteStart = performance.now()
    const scenarios = {}
    try {
      const specs = [
        {
          id: 'exposure',
          kind: 'exposure',
          prompts: [
            'A/B exposure round 1. Reply briefly.',
            'A/B exposure round 2. Reply briefly.',
            'A/B exposure round 3. Reply briefly.',
            'A/B exposure round 4. Reply briefly.',
          ],
        },
        {
          id: 'adaptive-task',
          kind: 'adaptive',
          // Neutral prompt: it must not name the echo tool, so the gateway's
          // keyword auto-unlock cannot pre-reveal the synthetic tool.
          prompts: ['Continue the current task.'],
        },
        {
          id: 'direct-call-guard',
          kind: 'direct-call-guard',
          // The fake model hallucinates a direct hidden-tool call without the
          // user naming the tool; progressive must deny execution.
          prompts: ['Continue the current task.'],
        },
      ]
      for (const spec of specs) {
        const sessionId = `anic-eval-${runId}-${spec.id}`.replace(/[^A-Za-z0-9_.-]/gu, '-')
        scenarios[spec.id] = await runScenario(sessionId, spec, spec.prompts)
      }
    } catch (error) {
      scenarios.__suiteError = {
        message: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      }
    }
    const payload = {
      probe: 'dsh-anicgate-eval-probe',
      probeVersion: '1.0.0',
      label,
      runId,
      presetId: state.presetId,
      presetError: state.presetError,
      host: {
        node: process.versions.node,
        electron: process.versions.electron ?? null,
        chrome: process.versions.chrome ?? null,
        platform: process.platform,
        arch: process.arch,
        pid: process.pid,
      },
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Math.round((performance.now() - suiteStart) * 100) / 100,
      memory: {
        before: memoryBefore,
        after: memorySnapshot(),
        rssDelta: memorySnapshot().rss - memoryBefore.rss,
        heapUsedDelta: memorySnapshot().heapUsed - memoryBefore.heapUsed,
      },
      echoExecutions: [...state.echoExecutions],
      scenarios,
    }
    const tempPath = `${resultPath}.tmp`
    await writeFile(tempPath, JSON.stringify(payload, null, 2), 'utf8')
    await rename(tempPath, resultPath)
    log.info?.(`[anic-eval-probe] results written (${label}/${runId})`)
  }

  ctx.effect(
    () => ctx.tools.register(echoTool, 'dsh-anicgate-eval-probe: echo'),
    'dsh-anicgate-eval-probe: echo',
  )
  ctx.effect(
    () => ctx.tools.register(readTool, 'dsh-anicgate-eval-probe: read'),
    'dsh-anicgate-eval-probe: read',
  )
  ctx.effect(
    () => ctx.llm.registerAdapter([PROVIDER], fakeAdapter),
    'dsh-anicgate-eval-probe: fake adapter',
  )
  ctx.on('agent/error', (payload) => {
    if (!state.active) return
    const error = payload?.error
    state.active.errors.push(
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error ?? payload ?? 'agent/error'),
    )
  })

  if (!triggerPath || !resultPath) {
    log.warn?.('[anic-eval-probe] missing ANIC_EVAL_TRIGGER or ANIC_EVAL_RESULT; idle')
    return
  }

  ctx.effect(() => {
    let stopped = false
    const timer = setInterval(() => {
      if (stopped || state.running) return
      if (!existsSync(triggerPath)) return
      void runSuite().catch((error) => {
        log.warn?.(
          `[anic-eval-probe] suite failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
        )
      })
    }, 200)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, 'dsh-anicgate-eval-probe: trigger watcher')
}
