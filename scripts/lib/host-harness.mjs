// scripts/lib/host-harness.mjs — 沙箱 E2E 与真机验证共享的隔离宿主夹具
// 职责：解析 DSH 运行时、启动临时 profile 的本地 web 服务、token 登录换 cookie、HTTP 调用与检查收集。
// 不涉及具体断言；profile/隔离目录/清理策略仍由各脚本持有，保持两份测试脚本的组合根。
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** 解析 DSH 运行时：显式 DSH_BIN > Windows 桌面内置 CLI > PATH 中的 dsh。 */
export function resolveDsh(env) {
  if (process.env.DSH_BIN) {
    return {
      cmd: process.env.DSH_BIN,
      prefix: [],
      shell: true,
      env: { ...env },
      label: process.env.DSH_BIN,
    }
  }
  if (process.platform === 'win32') {
    const candidates = [
      'D:/DSH/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd',
      'C:/DSH/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd',
    ]
    for (const bin of candidates) {
      if (!existsSync(bin)) continue
      const dir = dirname(bin)
      const exe = resolve(dir, '../../../..', 'DeepSeek Harness.exe')
      if (!existsSync(exe)) continue
      const cli = resolve(
        dir,
        '../../../app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js',
      )
      return {
        cmd: exe,
        prefix: ['--expose-internals', cli],
        shell: false,
        env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
        label: bin,
      }
    }
  }
  return { cmd: 'dsh', prefix: [], shell: false, env: { ...env }, label: 'dsh' }
}

/** 绑定一次隔离运行的宿主夹具；每个脚本独立持有状态，不共享全局。 */
export function createHostHarness({ root, env, runtime }) {
  const checks = []
  let server
  let serverOutput = ''
  let cookieHeader = ''

  function check(name, ok, detail = '') {
    checks.push({ name, ok: Boolean(ok), detail })
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
  }

  async function dsh(args, timeout = 300_000) {
    const result = await execFileAsync(runtime.cmd, [...runtime.prefix, ...args], {
      cwd: root,
      env: runtime.env,
      shell: runtime.shell,
      timeout,
      maxBuffer: 16 * 1024 * 1024,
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

  function waitForServer(child, timeoutMs = 120_000) {
    return new Promise((resolveServer, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`server did not announce URL:\n${serverOutput}`)),
        timeoutMs,
      )
      const onData = (chunk) => {
        serverOutput += String(chunk)
        const match = serverOutput.match(/dsh web: (http:\/\/127\.0\.0\.1:(\d+)\/\?token=[^\s]+)/u)
        if (!match?.[1]) return
        clearTimeout(timer)
        resolveServer({ port: Number(match[2]), url: match[1] })
      }
      child.stdout.on('data', onData)
      child.stderr.on('data', onData)
      child.on('exit', (code) => {
        clearTimeout(timer)
        reject(new Error(`server exited ${code}:\n${serverOutput}`))
      })
    })
  }

  async function stopServer() {
    if (!server?.pid) return
    if (process.platform === 'win32') {
      await execFileAsync('taskkill', ['/pid', String(server.pid), '/T', '/F']).catch(() => {})
    } else {
      server.kill('SIGTERM')
    }
    server = undefined
  }

  async function http(base, method, path, { body, headers = {}, raw = false } = {}) {
    const h = { ...headers }
    if (cookieHeader && !('cookie' in h)) h.cookie = cookieHeader
    if (body !== undefined && !('content-type' in h)) h['content-type'] = 'application/json'
    const res = await fetch(`${base}${path}`, {
      method,
      headers: h,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const text = await res.text()
    if (raw) return { status: res.status, headers: res.headers, text }
    let json
    try {
      json = text ? JSON.parse(text) : undefined
    } catch {
      json = undefined
    }
    return { status: res.status, headers: res.headers, text, json }
  }

  async function launchServer(profile, { announce = true } = {}) {
    serverOutput = ''
    const port = await freePort()
    server = spawn(
      runtime.cmd,
      [...runtime.prefix, profile, '--no-open', '--port', String(port)],
      {
        cwd: root,
        env: runtime.env,
        shell: runtime.shell,
      },
    )
    const info = await waitForServer(server)
    const base = `http://127.0.0.1:${info.port}`
    if (announce) console.log(`server: ${base}`)
    // 用一次性 token 换取会话 cookie（与浏览器打开 dsh web URL 等价）
    const loginRes = await fetch(info.url, { redirect: 'manual' })
    const setCookies =
      typeof loginRes.headers.getSetCookie === 'function' ? loginRes.headers.getSetCookie() : []
    cookieHeader = setCookies
      .map((c) => c.split(';')[0])
      .filter(Boolean)
      .join('; ')
    return { base, info, loginRes, setCookies }
  }

  return {
    checks,
    check,
    dsh,
    stopServer,
    http,
    launchServer,
    getCookieHeader: () => cookieHeader,
    getServerOutput: () => serverOutput,
  }
}