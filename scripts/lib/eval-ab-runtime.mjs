// scripts/lib/eval-ab-runtime.mjs — A/B 评估的运行参数、宿主进程、探针场景执行与 tokenizer
import { execFile, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { resolveDsh } from './host-harness.mjs'

const execFileAsync = promisify(execFile)

export const REALISTIC_PLUGIN_SPECS = [
  '@michengai/dsh-skills-manager',
  '@lynn123411/dsh-web-auth-url',
  'dsh-better-sidebar',
  '@yyfather/dsh-token-vault',
  'dsh-plugin-dev-kb',
  'dsh-free-search',
  'dsh-mcp-connector',
  'dsh-providers-hub',
]

export function parseArgs(argv, root) {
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

export function normalizeOptions(options) {
  const allowedSets = new Set(['minimal', 'realistic'])
  const allowedArms = new Set(['baseline', 'progressive', 'pass-through'])
  options.sets = options.sets.filter((s) => allowedSets.has(s))
  options.arms = options.arms.filter((a) => allowedArms.has(a))
  if (options.sets.length === 0) options.sets = ['minimal']
  if (options.arms.length === 0) options.arms = ['baseline', 'progressive']
  return options
}

export function createEvalHost(root) {
  const runtime = resolveDsh(process.env)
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
  return { runtime, dsh }
}

export async function freePort() {
  const socket = createServer()
  await new Promise((done) => socket.listen(0, '127.0.0.1', done))
  const address = socket.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await new Promise((done) => socket.close(done))
  if (!port) throw new Error('could not allocate a port')
  return port
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export async function fetchBridgeJson(url, port, path) {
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

export const fetchGatewayStatus = (url, port) =>
  fetchBridgeJson(url, port, '/api/tool-gateway/status')

export function waitForServer(child, outputRef, timeoutMs = 120_000) {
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

export async function stopServer(child) {
  if (!child?.pid) return
  if (process.platform === 'win32') {
    await execFileAsync('taskkill', ['/pid', String(child.pid), '/T', '/F']).catch(() => {})
  } else {
    child.kill('SIGTERM')
  }
}

export function detectRealisticPlugins() {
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

export function createTokenizer() {
  let tiktokenEncoder = null
  let info = { available: false, encoding: null, source: 'unavailable' }
  const candidates = [
    process.env.ANIC_EVAL_TIKTOKEN_PKG_DIR,
    join(homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', 'tiktoken'),
    join(homedir(), '.dsh', 'profiles', 'desktop'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const req = createRequire(join(candidate, 'package.json'))
      const tiktoken = req('tiktoken')
      tiktokenEncoder = tiktoken.get_encoding('cl100k_base')
      info = {
        available: true,
        encoding: 'cl100k_base',
        source: 'reference BPE tokenizer (not the plugin estimator)',
      }
      break
    } catch {
      // try next candidate
    }
  }
  function tokenizeRequestTools(request) {
    if (!tiktokenEncoder) return null
    try {
      return tiktokenEncoder.encode(JSON.stringify(request.tools ?? [])).length
    } catch {
      return null
    }
  }
  return { tiktoken: info, tokenizeRequestTools }
}

export async function runOne(ctx, { set, arm, run, realisticPlugins }) {
  const { root, probeDir, runtime, dsh, tokenizeRequestTools } = ctx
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

export function resolveEvalPaths(root, probeDir) {
  return { root, probeDir, ...createEvalHost(root) }
}