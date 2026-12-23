#!/usr/bin/env node
/**
 * scripts/eval-ab.mjs — real DSH host A/B evaluation for dsh-plugin-anicgate.
 *
 * Compares real isolated DSH web profiles:
 *   baseline      = plugin NOT installed
 *   progressive   = plugin installed with v1.24 default config (progressive + open admission)
 *   pass-through  = plugin installed with explicit unmanagedPolicy: pass-through (control)
 *
 * Every arm loads eval/probe-plugin (deterministic fake LLM adapter + synthetic
 * echo tool). The probe drives real agent sessions through the real DSH loop,
 * system-prompt assembly, tool pipeline and Gateway hooks, then records every
 * provider-visible request. Nothing touches the real ~/.dsh profiles or data.
 *
 * Usage:
 *   node scripts/eval-ab.mjs [--runs=3] [--sets=minimal,realistic]
 *                            [--arms=baseline,progressive,pass-through]
 *                            [--out=.tmp/eval-ab-<timestamp>]
 */
import { execFile, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const probeDir = join(root, 'eval', 'probe-plugin')
const PLUGIN_VERSION = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version

const REALISTIC_PLUGIN_SPECS = [
  '@michengai/dsh-skills-manager',
  '@lynn123411/dsh-web-auth-url',
  'dsh-better-sidebar',
  '@yyfather/dsh-token-vault',
  'dsh-plugin-dev-kb',
  'dsh-free-search',
  'dsh-mcp-connector',
  'dsh-providers-hub',
]

function parseArgs(argv) {
  const out = {
    runs: 3,
    sets: ['minimal', 'realistic'],
    arms: ['baseline', 'progressive', 'pass-through'],
    outDir: join(root, '.tmp', `eval-ab-${Date.now().toString(36)}`),
  }
  for (const arg of argv) {
    if (arg.startsWith('--runs=')) out.runs = Math.max(1, Number.parseInt(arg.slice(7), 10) || 3)
    else if (arg.startsWith('--sets='))
      out.sets = arg
        .slice(7)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    else if (arg.startsWith('--arms='))
      out.arms = arg
        .slice(7)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    else if (arg.startsWith('--out=')) out.outDir = resolve(root, arg.slice(6))
  }
  return out
}

const options = parseArgs(process.argv.slice(2))
const allowedSets = new Set(['minimal', 'realistic'])
const allowedArms = new Set(['baseline', 'progressive', 'pass-through'])
options.sets = options.sets.filter((s) => allowedSets.has(s))
options.arms = options.arms.filter((a) => allowedArms.has(a))
if (options.sets.length === 0) options.sets = ['minimal']
if (options.arms.length === 0) options.arms = ['baseline', 'progressive']

function resolveDsh() {
  if (process.env.DSH_BIN) {
    return { cmd: process.env.DSH_BIN, prefix: [], shell: true, label: process.env.DSH_BIN }
  }
  if (process.platform === 'win32') {
    for (const bin of [
      'D:/DSH/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd',
      'C:/DSH/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd',
    ]) {
      if (!existsSync(bin)) continue
      const dir = dirname(bin)
      const exe = resolve(dir, '../../../..', 'DeepSeek Harness.exe')
      if (!existsSync(exe)) continue
      const cli = resolve(
        dir,
        '../../../app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
      )
      return { cmd: exe, prefix: ['--expose-internals', cli], shell: false, label: bin }
    }
  }
  return { cmd: 'dsh', prefix: [], shell: false, label: 'dsh' }
}

const runtime = resolveDsh()
const checks = []
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 800) })
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${String(detail).slice(0, 800)}` : ''}`,
  )
}

async function dsh(args, env, timeout = 300_000) {
  const result = await execFileAsync(runtime.cmd, [...runtime.prefix, ...args], {
    cwd: root,
    env,
    shell: runtime.shell,
    timeout,
    maxBuffer: 32 * 1024 * 1024,
  })
  return `${result.stdout}\n${result.stderr}`
}

async function freePort() {
  const socket = createServer()
  await new Promise((done) => socket.listen(0, '127.0.0.1', done))
  const address = socket.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await new Promise((done) => socket.close(done))
  if (!port) throw new Error('could not allocate a port')
  return port
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function fetchBridgeJson(url, port, path) {
  try {
    const login = await fetch(url, { redirect: 'manual' })
    const setCookies =
      typeof login.headers.getSetCookie === 'function' ? login.headers.getSetCookie() : []
    const cookie = setCookies
      .map((c) => c.split(';')[0])
      .filter(Boolean)
      .join('; ')
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      headers: cookie ? { cookie } : {},
    })
    const text = await res.text()
    if (!res.ok) return { status: res.status, error: text.slice(0, 500) }
    return JSON.parse(text)
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

const fetchGatewayStatus = (url, port) => fetchBridgeJson(url, port, '/api/tool-gateway/status')

function waitForServer(child, outputRef, timeoutMs = 120_000) {
  return new Promise((resolveServer, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`server did not announce URL:\n${outputRef.text.slice(-4000)}`)),
      timeoutMs,
    )
    const onData = (chunk) => {
      outputRef.text += String(chunk)
      const match = outputRef.text.match(/dsh web: (http:\/\/127\.0\.0\.1:(\d+)\/\?token=[^\s]+)/u)
      if (!match?.[1]) return
      clearTimeout(timer)
      resolveServer({ port: Number(match[2]), url: match[1] })
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`server exited ${code}:\n${outputRef.text.slice(-4000)}`))
    })
  })
}

async function stopServer(child) {
  if (!child?.pid) return
  if (process.platform === 'win32') {
    await execFileAsync('taskkill', ['/pid', String(child.pid), '/T', '/F']).catch(() => {})
  } else {
    child.kill('SIGTERM')
  }
}

function detectRealisticPlugins() {
  const baseDir =
    process.env.ANIC_EVAL_REAL_PLUGINS_DIR ??
    join(homedir(), '.dsh', 'profiles', 'desktop', 'node_modules')
  const found = []
  for (const spec of REALISTIC_PLUGIN_SPECS) {
    const dir = join(baseDir, ...spec.split('/'))
    if (existsSync(join(dir, 'package.json'))) found.push({ spec, dir: dir.replaceAll('\\', '/') })
  }
  return found
}

let tiktokenEncoder = null
function initTiktoken() {
  const candidates = [
    process.env.ANIC_EVAL_TIKTOKEN_PKG_DIR,
    join(homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', 'tiktoken'),
    join(homedir(), '.dsh', 'profiles', 'desktop'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const pkgJson = existsSync(join(candidate, 'package.json'))
        ? join(candidate, 'package.json')
        : join(candidate, 'package.json')
      const req = createRequire(pkgJson)
      const tiktoken = req('tiktoken')
      tiktokenEncoder = tiktoken.get_encoding('cl100k_base')
      return {
        available: true,
        encoding: 'cl100k_base',
        source: 'reference BPE tokenizer (not the plugin estimator)',
      }
    } catch {
      // try next candidate
    }
  }
  return { available: false, encoding: null, source: 'unavailable' }
}

function tokenizeRequestTools(request) {
  if (!tiktokenEncoder) return null
  try {
    return tiktokenEncoder.encode(JSON.stringify(request.tools ?? [])).length
  } catch {
    return null
  }
}

function median(values) {
  const nums = values
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b)
  if (nums.length === 0) return null
  const mid = Math.floor(nums.length / 2)
  return nums.length % 2 === 1
    ? nums[mid]
    : Math.round(((nums[mid - 1] + nums[mid]) / 2) * 100) / 100
}

function minOf(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v))
  return nums.length ? Math.min(...nums) : null
}

function maxOf(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v))
  return nums.length ? Math.max(...nums) : null
}

function pctDelta(from, to) {
  if (typeof from !== 'number' || typeof to !== 'number' || from === 0) return null
  return Math.round(((to - from) / from) * 10000) / 100
}

function extractMetrics(record) {
  const scenarios = record.result?.scenarios ?? {}
  const exposure = scenarios.exposure ?? { requests: [] }
  const exposureReq0 = exposure.requests?.[0] ?? null
  const exposureReq1 = exposure.requests?.[1] ?? null
  const exposureReq2 = exposure.requests?.[2] ?? null
  const exposureReq3 = exposure.requests?.[3] ?? null
  const sameToolSet = (a, b) =>
    Boolean(a && b) && a.toolsFingerprint === b.toolsFingerprint && a.toolCount === b.toolCount
  const adaptive = scenarios['adaptive-task'] ?? { requests: [] }
  const guard = scenarios['direct-call-guard'] ?? { requests: [] }
  const allToolResults = (scenario) =>
    (scenario.requests ?? []).flatMap((request) => request.toolResults ?? [])
  const adaptiveResults = allToolResults(adaptive)
  const guardResults = allToolResults(guard)
  const adaptiveTokenSums = (scenario, field) =>
    (scenario.requests ?? []).reduce((sum, request) => sum + (request[field] ?? 0), 0)
  const searchFoundEcho = adaptiveResults.some((result) => result.text.includes('anic_eval_echo'))
  const activationAccepted = adaptiveResults.some(
    (result) =>
      result.text.includes('"ACTIVATED"') ||
      result.text.includes('"ALREADY_ACTIVE"') ||
      result.text.includes('ACTIVATED') ||
      result.text.includes('ALREADY_ACTIVE'),
  )
  const guardBlockedResult =
    guardResults.find((result) => result.isError) ?? guardResults[0] ?? null
  return {
    arm: record.arm,
    set: record.set,
    run: record.run,
    startupMs: record.startupMs,
    suiteDurationMs: record.result?.durationMs ?? null,
    hostVersion: record.hostVersion,
    host: record.result?.host ?? null,
    memory: record.result?.memory ?? null,
    exposure: {
      requestCount: exposure.requestCount ?? 0,
      toolCount: exposureReq0?.toolCount ?? null,
      toolTokensHeuristic: exposureReq0?.toolTokensHeuristic ?? null,
      toolTokensTiktoken: exposureReq0?.toolTokensTiktoken ?? null,
      toolSchemaChars: exposureReq0?.toolSchemaChars ?? null,
      toolSchemaBytes: exposureReq0?.toolSchemaBytes ?? null,
      requestTokensHeuristic: exposureReq0?.requestTokensHeuristic ?? null,
      nonToolTokensHeuristic: exposureReq0?.nonToolTokensHeuristic ?? null,
      systemMessageChars: exposureReq0?.systemMessageChars ?? null,
      hasGatewayTools: exposureReq0?.hasGatewayTools ?? false,
      hasGatewayStatus: exposureReq0?.hasGatewayStatus ?? false,
      hasEcho: exposureReq0?.hasEcho ?? false,
      // A host may add or retire route-dependent tools (for example web search/fetch) during
      // startup; measure settled stability from turn 3 to turn 4 and record earlier pairs.
      firstTurnStable: sameToolSet(exposureReq0, exposureReq1),
      secondTurnStable: sameToolSet(exposureReq1, exposureReq2),
      stableAcrossTurns: sameToolSet(exposureReq2, exposureReq3),
      fingerprint:
        exposureReq3?.toolsFingerprint ??
        exposureReq2?.toolsFingerprint ??
        exposureReq0?.toolsFingerprint ??
        null,
      toolNames: exposureReq0?.toolNames ?? [],
      toolNamesSecondTurn: exposureReq1?.toolNames ?? [],
      settledToolCount: exposureReq3?.toolCount ?? exposureReq2?.toolCount ?? null,
      settledToolTokensHeuristic:
        exposureReq3?.toolTokensHeuristic ?? exposureReq2?.toolTokensHeuristic ?? null,
      settledToolTokensTiktoken:
        exposureReq3?.toolTokensTiktoken ?? exposureReq2?.toolTokensTiktoken ?? null,
      toolNamesSettled: exposureReq3?.toolNames ?? [],
    },
    adaptive: {
      requestCount: adaptive.requestCount ?? 0,
      echoExecuted: adaptive.echoExecuted ?? 0,
      echoExecutions: adaptive.echoExecutions ?? [],
      toolTokensSumHeuristic: adaptiveTokenSums(adaptive, 'toolTokensHeuristic'),
      toolTokensSumTiktoken:
        (adaptive.requests ?? []).length > 0 &&
        (adaptive.requests ?? []).every((r) => typeof r.toolTokensTiktoken === 'number')
          ? adaptiveTokenSums(adaptive, 'toolTokensTiktoken')
          : null,
      requestTokensSumHeuristic: adaptiveTokenSums(adaptive, 'requestTokensHeuristic'),
      searchFoundEcho,
      activationAccepted,
      durationMs: adaptive.durationMs ?? null,
      turnDurationsMs: adaptive.turnDurationsMs ?? [],
      errors: adaptive.errors ?? [],
      toolResults: adaptiveResults.map((result) => ({
        isError: result.isError,
        text: result.text.slice(0, 500),
      })),
    },
    guard: {
      requestCount: guard.requestCount ?? 0,
      echoExecuted: guard.echoExecuted ?? 0,
      echoExecutions: guard.echoExecutions ?? [],
      blocked: (guard.echoExecuted ?? 0) === 0,
      result: guardBlockedResult
        ? { isError: guardBlockedResult.isError, text: guardBlockedResult.text.slice(0, 600) }
        : null,
      errors: guard.errors ?? [],
      durationMs: guard.durationMs ?? null,
    },
  }
}

async function runOne({ set, arm, run, realisticPlugins }) {
  const label = `${set}/${arm}/run${run}`
  const sandbox = await mkdtemp(join(tmpdir(), 'dsh-anicgate-eval-'))
  const env = { ...process.env, DSH_HOME: join(sandbox, 'home'), ELECTRON_RUN_AS_NODE: '1' }
  const profile = `dsh-anicgate-eval-${process.pid}-${run}-${arm}-${Date.now().toString(36)}`
  const profileDir = join(env.DSH_HOME, 'profiles', profile)
  const workdir = join(sandbox, 'work')
  const triggerPath = join(sandbox, 'trigger.flag')
  const resultPath = join(sandbox, 'result.json')
  let server
  const serverOutput = { text: '' }
  const spawnStart = performance.now()
  try {
    await mkdir(workdir, { recursive: true })
    await dsh([profile, '--from-default-profile', 'web', '--dump-config'], env)
    const linkPath = (p) => `link:${p.replaceAll('\\', '/')}`
    if (set === 'realistic') {
      for (const plugin of realisticPlugins)
        await dsh(['plugin', '--profile', profile, 'add', linkPath(plugin.dir)], env)
    }
    // Probe is always linked, in every arm, so both sides share the same harness.
    await dsh(['plugin', '--profile', profile, 'add', linkPath(probeDir)], env)
    if (arm === 'progressive' || arm === 'pass-through') {
      await dsh(['plugin', '--profile', profile, 'add', linkPath(root)], env)
    }
    if (arm === 'pass-through') {
      await writeFile(
        join(profileDir, 'cordis.patch.yml'),
        `- id: dsh-plugin-anicgate\n  config:\n    enabled: true\n    mode: scope-restrict\n    unmanagedPolicy: pass-through\n`,
        'utf8',
      )
    } else if (arm === 'progressive') {
      // No patch: exercise the real shipped v1.20 default configuration.
      if (existsSync(join(profileDir, 'cordis.patch.yml'))) {
        await rm(join(profileDir, 'cordis.patch.yml'), { force: true })
      }
    }
    const port = await freePort()
    server = spawn(runtime.cmd, [...runtime.prefix, profile, '--no-open', '--port', String(port)], {
      cwd: root,
      env: {
        ...env,
        ANIC_EVAL_TRIGGER: triggerPath,
        ANIC_EVAL_RESULT: resultPath,
        ANIC_EVAL_LABEL: label,
        ANIC_EVAL_RUN: `${set}-${arm}-${run}`,
        ANIC_EVAL_CWD: workdir,
        ...(process.env.ANIC_EVAL_PRESET ? { ANIC_EVAL_PRESET: process.env.ANIC_EVAL_PRESET } : {}),
      },
      shell: runtime.shell,
    })
    const info = await waitForServer(server, serverOutput)
    const startupMs = Math.round(performance.now() - spawnStart)
    const gatewayStatusBefore =
      arm === 'baseline' ? null : await fetchGatewayStatus(info.url, info.port)
    const gatewayPoolBefore =
      arm === 'baseline'
        ? null
        : await fetchBridgeJson(info.url, info.port, '/api/tool-gateway/pool')
    const gatewaySessionsBefore =
      arm === 'baseline'
        ? null
        : await fetchBridgeJson(info.url, info.port, '/api/tool-gateway/sessions')
    await writeFile(triggerPath, 'go', 'utf8')
    const deadline = Date.now() + 120_000
    while (Date.now() < deadline) {
      if (existsSync(resultPath)) break
      if (server.exitCode !== null)
        throw new Error(
          `server exited early with ${server.exitCode}\n${serverOutput.text.slice(-4000)}`,
        )
      await sleep(100)
    }
    if (!existsSync(resultPath)) {
      throw new Error(
        `evaluation probe did not produce result within timeout\n${serverOutput.text.slice(-4000)}`,
      )
    }
    const result = JSON.parse(await readFile(resultPath, 'utf8'))
    const gatewayStatusAfter =
      arm === 'baseline' ? null : await fetchGatewayStatus(info.url, info.port)
    const gatewaySessionsAfter =
      arm === 'baseline'
        ? null
        : await fetchBridgeJson(info.url, info.port, '/api/tool-gateway/sessions')
    for (const scenario of Object.values(result.scenarios ?? {})) {
      if (!scenario || !Array.isArray(scenario.requests)) continue
      for (const request of scenario.requests) {
        request.toolTokensTiktoken = tokenizeRequestTools(request)
      }
    }
    return {
      label,
      set,
      arm,
      run,
      startupMs,
      hostVersion: '',
      gatewayStatusBefore,
      gatewayPoolBefore,
      gatewaySessionsBefore,
      gatewayStatusAfter,
      gatewaySessionsAfter,
      serverLogTail: serverOutput.text.slice(-1500),
      result,
    }
  } finally {
    await stopServer(server)
    if (process.env.ANIC_EVAL_KEEP_SANDBOX === '1') {
      console.log(`[keep-sandbox] ${sandbox}`)
    } else {
      await rm(sandbox, { recursive: true, force: true }).catch(() => {})
    }
  }
}

function parseHostVersion(versionOut) {
  return (
    /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/u.exec(
      versionOut.replace(/^\[[^\n]*\n/gmu, ''),
    )?.[1] ?? ''
  )
}

function aggregate(records) {
  const groups = new Map()
  for (const record of records) {
    const key = `${record.set}|${record.arm}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(extractMetrics(record))
  }
  const agg = {}
  for (const [key, metrics] of groups) {
    const [set, arm] = key.split('|')
    const pick = (fn) => ({
      median: median(metrics.map(fn)),
      min: minOf(metrics.map(fn)),
      max: maxOf(metrics.map(fn)),
    })
    agg[key] = {
      set,
      arm,
      runs: metrics.length,
      startupMs: pick((m) => m.startupMs),
      exposureToolCount: pick((m) => m.exposure.toolCount),
      exposureToolTokensHeuristic: pick((m) => m.exposure.toolTokensHeuristic),
      exposureToolTokensTiktoken: pick((m) => m.exposure.toolTokensTiktoken),
      settledToolCount: pick((m) => m.exposure.settledToolCount),
      settledToolTokensHeuristic: pick((m) => m.exposure.settledToolTokensHeuristic),
      settledToolTokensTiktoken: pick((m) => m.exposure.settledToolTokensTiktoken),
      exposureRequestTokensHeuristic: pick((m) => m.exposure.requestTokensHeuristic),
      exposureNonToolTokensHeuristic: pick((m) => m.exposure.nonToolTokensHeuristic),
      adaptiveRequestCount: pick((m) => m.adaptive.requestCount),
      adaptiveToolTokensSumHeuristic: pick((m) => m.adaptive.toolTokensSumHeuristic),
      adaptiveToolTokensSumTiktoken: pick((m) => m.adaptive.toolTokensSumTiktoken),
      adaptiveDurationMs: pick((m) => m.adaptive.durationMs),
      guardEchoExecuted: pick((m) => m.guard.echoExecuted),
      stable: metrics.every((m) => m.exposure.stableAcrossTurns),
      allWorkflowOk: metrics.every(
        (m) => m.adaptive.echoExecuted >= 1 && m.guard.errors.length === 0,
      ),
      toolNames: metrics[0]?.exposure.toolNames ?? [],
      metrics,
    }
  }
  return agg
}

function fmtRange(p) {
  if (!p || p.median === null || p.median === undefined) return 'n/a'
  if (p.min === p.max) return String(p.median)
  return `${p.median} [${p.min}–${p.max}]`
}

function printSummary(records, agg) {
  console.log('\n=== A/B evaluation metrics (median [min–max] across runs) ===')
  const rows = Object.values(agg).sort((a, b) => {
    const setOrder = { minimal: 0, realistic: 1 }
    return (setOrder[a.set] ?? 9) - (setOrder[b.set] ?? 9) || a.arm.localeCompare(b.arm)
  })
  for (const row of rows) {
    const first = row.metrics[0]
    console.log(
      [
        `[${row.set}/${row.arm}]`,
        `tools=${fmtRange(row.exposureToolCount)}`,
        `settledTools=${fmtRange(row.settledToolCount)}`,
        `toolTok(heuristic)=${fmtRange(row.exposureToolTokensHeuristic)}`,
        `toolTok(cl100k)=${fmtRange(row.exposureToolTokensTiktoken)}`,
        `settledToolTok(cl100k)=${fmtRange(row.settledToolTokensTiktoken)}`,
        `reqTok=${fmtRange(row.exposureRequestTokensHeuristic)}`,
        `stable=${row.stable}`,
        `workflowReqs=${fmtRange(row.adaptiveRequestCount)}`,
        `workflowTokSum=${fmtRange(row.adaptiveToolTokensSumHeuristic)}`,
        `workflowOk=${row.allWorkflowOk}`,
        `guardEcho=${fmtRange(row.guardEchoExecuted)}`,
        `startupMs=${fmtRange(row.startupMs)}`,
      ].join(' '),
    )
    if (first) {
      console.log(
        `  adaptive: searchFoundEcho=${first.adaptive.searchFoundEcho} activationAccepted=${first.adaptive.activationAccepted} errors=${JSON.stringify(first.adaptive.errors)}`,
      )
      console.log(
        `  guard: blocked=${first.guard.blocked} result=${JSON.stringify(first.guard.result).slice(0, 300)}`,
      )
    }
  }
  console.log(`total runs=${records.length}`)
}

async function writeOutputs(outDir, summary) {
  await mkdir(outDir, { recursive: true })
  await writeFile(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8')
  const lines = []
  lines.push('# A/B evaluation summary')
  lines.push('')
  lines.push(`- generatedAt: ${summary.generatedAt}`)
  lines.push(`- hostVersion: ${summary.hostVersion}`)
  lines.push(`- pluginVersion: ${summary.pluginVersion}`)
  lines.push(`- runsPerArm: ${summary.runs}`)
  lines.push(
    `- tokenizers: heuristic = gateway 03 §5.1; tiktoken = ${summary.tiktoken.encoding ?? 'unavailable'}`,
  )
  lines.push('')
  lines.push(
    '| set | arm | runs | startupMs | tools | settled tools | toolTok heuristic | toolTok cl100k | settled toolTok cl100k | reqTok heuristic | stable | workflow reqs | workflow toolTok sum | guard echo executed | workflow ok |',
  )
  lines.push(
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  )
  for (const row of Object.values(summary.aggregate)) {
    lines.push(
      `| ${row.set} | ${row.arm} | ${row.runs} | ${fmtRange(row.startupMs)} | ${fmtRange(row.exposureToolCount)} | ${fmtRange(row.settledToolCount)} | ${fmtRange(row.exposureToolTokensHeuristic)} | ${fmtRange(row.exposureToolTokensTiktoken)} | ${fmtRange(row.settledToolTokensTiktoken)} | ${fmtRange(row.exposureRequestTokensHeuristic)} | ${row.stable} | ${fmtRange(row.adaptiveRequestCount)} | ${fmtRange(row.adaptiveToolTokensSumHeuristic)} | ${fmtRange(row.guardEchoExecuted)} | ${row.allWorkflowOk} |`,
    )
  }
  lines.push('')
  lines.push(`checks: ${summary.checks.filter((c) => c.ok).length}/${summary.checks.length} passed`)
  for (const c of summary.checks.filter((c) => !c.ok))
    lines.push(`- FAIL: ${c.name} :: ${c.detail}`)
  await writeFile(join(outDir, 'summary.md'), lines.join('\n') + '\n', 'utf8')
}

async function main() {
  await mkdir(options.outDir, { recursive: true })
  console.log(
    `dsh=${runtime.label}\nplugin=${root}\npluginVersion=${PLUGIN_VERSION}\nout=${options.outDir}`,
  )
  check('built lib/index.js exists', existsSync(join(root, 'lib', 'index.js')))
  check('built client.js exists', existsSync(join(root, 'client.js')))
  check('probe plugin exists', existsSync(join(probeDir, 'index.js')))
  const tiktoken = initTiktoken()
  const realisticPlugins = detectRealisticPlugins()
  let hostVersion = ''
  try {
    hostVersion = parseHostVersion(
      await dsh(['--version'], { ...process.env, ELECTRON_RUN_AS_NODE: '1' }),
    )
  } catch (error) {
    console.log(`WARN host --version failed: ${error.message}`)
  }
  console.log(
    `hostVersion=${hostVersion} tiktoken=${tiktoken.available ? tiktoken.encoding : 'unavailable'} realisticPlugins=${realisticPlugins.length}`,
  )

  const records = []
  for (const set of options.sets) {
    if (set === 'realistic' && realisticPlugins.length === 0) {
      console.log('SKIP set=realistic (no real third-party plugins found)')
      continue
    }
    for (const arm of options.arms) {
      for (let run = 1; run <= options.runs; run++) {
        console.log(`\n--- ${set}/${arm}/run${run} ---`)
        try {
          const record = await runOne({ set, arm, run, realisticPlugins })
          record.hostVersion = record.hostVersion || hostVersion
          const metrics = extractMetrics(record)
          const exp = metrics.exposure
          console.log(
            `ok tools=${exp.toolCount} toolTok=${exp.toolTokensHeuristic} cl100k=${exp.toolTokensTiktoken} reqTok=${exp.requestTokensHeuristic} stable=${exp.stableAcrossTurns} gateway_tools=${exp.hasGatewayTools} echo=${exp.hasEcho} adaptiveReqs=${metrics.adaptive.requestCount} echoExec=${metrics.adaptive.echoExecuted} guardEcho=${metrics.guard.echoExecuted} startupMs=${record.startupMs}`,
          )
          if (metrics.adaptive.errors.length)
            console.log('adaptive errors:', metrics.adaptive.errors)
          if (metrics.guard.errors.length) console.log('guard errors:', metrics.guard.errors)
          await writeFile(
            join(options.outDir, `raw-${set}-${arm}-run${run}.json`),
            JSON.stringify(record, null, 2),
            'utf8',
          )
          records.push(record)
        } catch (error) {
          check(
            `${set}/${arm}/run${run} completed`,
            false,
            error instanceof Error ? error.message : String(error),
          )
        }
      }
    }
  }

  // Invariant checks derived from real-host observations.
  for (const record of records) {
    const m = extractMetrics(record)
    const tag = `${record.set}/${record.arm}/run${record.run}`
    const isPtcProjection =
      m.exposure.toolNames.length === 1 && m.exposure.toolNames[0] === 'run_code'
    check(`${tag} exposure captured four turns`, m.exposure.requestCount === 4)
    check(
      `${tag} settled tool set stable across turns 3-4`,
      m.exposure.stableAcrossTurns,
      `fp=${m.exposure.fingerprint}`,
    )
    if (!isPtcProjection) {
      check(
        `${tag} adaptive workflow echoed exactly once`,
        m.adaptive.echoExecuted === 1,
        `echoExecuted=${m.adaptive.echoExecuted}`,
      )
    }
    check(
      `${tag} probe errors empty`,
      m.adaptive.errors.length === 0 && m.guard.errors.length === 0,
      JSON.stringify([...m.adaptive.errors, ...m.guard.errors]),
    )
    if (isPtcProjection) {
      // PTC presets expose only run_code (program entry); synthetic probe tools stay hidden
      // behind the host preset scope, so both arms must show identical run_code-only exposure
      // and the gateway must not inject gateway_tools or clamp run_code away.
      check(
        `${tag} ptc projection exposes run_code`,
        m.exposure.toolNames.includes('run_code') &&
          m.exposure.toolNamesSettled.includes('run_code'),
        JSON.stringify(m.exposure.toolNames),
      )
      check(
        `${tag} ptc projection keeps host preset scope only`,
        !m.exposure.hasEcho &&
          !m.exposure.hasGatewayTools &&
          m.exposure.toolNamesSettled.length === 1 &&
          m.exposure.toolNamesSettled[0] === 'run_code',
        JSON.stringify(m.exposure.toolNamesSettled),
      )
      check(
        `${tag} ptc probe stays within host preset scope`,
        m.adaptive.echoExecuted === 0 && m.guard.echoExecuted === 0,
        `adaptive=${m.adaptive.echoExecuted} guard=${m.guard.echoExecuted}`,
      )
      check(
        `${tag} ptc probe stays bounded`,
        m.adaptive.requestCount === 1 && m.guard.requestCount >= 1 && m.guard.requestCount <= 2,
        `adaptive=${m.adaptive.requestCount} guard=${m.guard.requestCount}`,
      )
    } else if (record.arm === 'baseline') {
      check(
        `${tag} baseline exposes echo directly`,
        m.exposure.hasEcho && !m.exposure.hasGatewayTools,
      )
      check(
        `${tag} baseline adaptive takes 2 requests`,
        m.adaptive.requestCount === 2,
        `requests=${m.adaptive.requestCount}`,
      )
      check(
        `${tag} baseline direct call executes echo`,
        m.guard.echoExecuted === 1,
        `echoExecuted=${m.guard.echoExecuted}`,
      )
    } else if (record.arm === 'pass-through') {
      check(
        `${tag} pass-through exposes echo directly`,
        m.exposure.hasEcho && !m.exposure.hasGatewayTools,
      )
      check(
        `${tag} pass-through adaptive takes 2 requests`,
        m.adaptive.requestCount === 2,
        `requests=${m.adaptive.requestCount}`,
      )
      check(
        `${tag} pass-through direct call executes echo`,
        m.guard.echoExecuted === 1,
        `echoExecuted=${m.guard.echoExecuted}`,
      )
    } else if (record.arm === 'progressive') {
      check(`${tag} progressive exposes gateway_tools`, m.exposure.hasGatewayTools)
      check(`${tag} progressive hides echo in initial exposure`, !m.exposure.hasEcho)
      check(`${tag} progressive adaptive discovers echo via search`, m.adaptive.searchFoundEcho)
      check(`${tag} progressive adaptive activation accepted`, m.adaptive.activationAccepted)
      check(
        `${tag} progressive adaptive takes 4 requests`,
        m.adaptive.requestCount === 4,
        `requests=${m.adaptive.requestCount}`,
      )
      check(
        `${tag} progressive guard blocks unactivated direct call`,
        m.guard.echoExecuted === 0,
        `echoExecuted=${m.guard.echoExecuted}`,
      )
      const errorResult = m.guard.result
      check(
        `${tag} progressive guard returns tool error on unactivated call`,
        Boolean(errorResult) && errorResult.isError === true,
        JSON.stringify(errorResult),
      )
    }
  }

  // Cross-arm deltas per set against baseline medians.
  const agg = aggregate(records)
  const deltas = {}
  for (const set of options.sets) {
    const base = agg[`${set}|baseline`]
    const prog = agg[`${set}|progressive`]
    if (!base || !prog) continue
    const baseTools = base.exposureToolCount.median
    const progTools = prog.exposureToolCount.median
    const baseHeur = base.exposureToolTokensHeuristic.median
    const progHeur = prog.exposureToolTokensHeuristic.median
    const baseTik = base.exposureToolTokensTiktoken.median
    const progTik = prog.exposureToolTokensTiktoken.median
    const baseReq = base.exposureRequestTokensHeuristic.median
    const progReq = prog.exposureRequestTokensHeuristic.median
    const baseSettledTik = base.settledToolTokensTiktoken.median
    const progSettledTik = prog.settledToolTokensTiktoken.median
    const baseAdaptive = base.adaptiveToolTokensSumHeuristic.median
    const progAdaptive = prog.adaptiveToolTokensSumHeuristic.median
    deltas[set] = {
      toolCountSaved: baseTools !== null && progTools !== null ? baseTools - progTools : null,
      toolCountSavedPct: pctDelta(baseTools, progTools),
      toolTokensHeuristicSaved: baseHeur !== null && progHeur !== null ? baseHeur - progHeur : null,
      toolTokensHeuristicSavedPct: pctDelta(baseHeur, progHeur),
      toolTokensTiktokenSaved: baseTik !== null && progTik !== null ? baseTik - progTik : null,
      toolTokensTiktokenSavedPct: pctDelta(baseTik, progTik),
      requestTokensHeuristicSaved: baseReq !== null && progReq !== null ? baseReq - progReq : null,
      requestTokensHeuristicSavedPct: pctDelta(baseReq, progReq),
      settledToolTokensTiktokenSaved:
        baseSettledTik !== null && progSettledTik !== null ? baseSettledTik - progSettledTik : null,
      settledToolTokensTiktokenSavedPct: pctDelta(baseSettledTik, progSettledTik),
      adaptiveToolTokensSumRatio:
        baseAdaptive && progAdaptive
          ? Math.round((progAdaptive / baseAdaptive) * 1000) / 1000
          : null,
      addedTools: prog.toolNames.filter((name) => !base.toolNames.includes(name)),
      removedTools: base.toolNames.filter((name) => !prog.toolNames.includes(name)),
    }
    if (set === 'realistic') {
      check(
        `${set} progressive exposes fewer tools than baseline`,
        baseTools !== null && progTools !== null && progTools < baseTools,
        `baseline=${baseTools} progressive=${progTools}`,
      )
      check(
        `${set} progressive initial tool tokens lower than baseline (heuristic)`,
        baseHeur !== null && progHeur !== null && progHeur < baseHeur,
        `baseline=${baseHeur} progressive=${progHeur}`,
      )
      if (baseTik !== null && progTik !== null) {
        check(
          `${set} progressive initial tool tokens lower than baseline (cl100k_base)`,
          progTik < baseTik,
          `baseline=${baseTik} progressive=${progTik}`,
        )
      }
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    hostVersion,
    pluginVersion: PLUGIN_VERSION,
    runs: options.runs,
    sets: options.sets,
    arms: options.arms,
    tiktoken,
    realisticPlugins: realisticPlugins.map((p) => p.spec),
    deltas,
    aggregate: agg,
    checks,
    ok: checks.every((c) => c.ok),
  }
  await writeOutputs(options.outDir, summary)
  printSummary(records, agg)
  console.log('\nDeltas vs baseline:', JSON.stringify(deltas, null, 2))
  const failed = checks.filter((c) => !c.ok)
  console.log(
    `\nchecks: ${checks.length - failed.length}/${checks.length} passed; summary=${join(options.outDir, 'summary.json')}`,
  )
  if (failed.length > 0) process.exitCode = 1
}

await main()
