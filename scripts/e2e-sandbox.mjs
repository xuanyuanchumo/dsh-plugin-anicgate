#!/usr/bin/env node
// scripts/e2e-sandbox.mjs — 沙箱端到端测试：临时 DSH_HOME + 真实 DSH CLI + 本地插件链接 + 真实 HTTP 服务
// 不触碰用户真实 ~/.dsh；结束时自动清理（DSH_KEEP_SANDBOX=1 可保留排障）。
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const suffix = `${process.pid}-${Date.now().toString(36)}`
const profile = `dsh-anicgate-e2e-${suffix}`
const sandbox = await mkdtemp(join(tmpdir(), 'dsh-anicgate-e2e-'))
const env = { ...process.env, DSH_HOME: join(sandbox, 'home') }
const profileDir = join(env.DSH_HOME, 'profiles', profile)
const checks = []
let server
let serverOutput = ''
let cookieHeader = ''

function resolveDsh() {
  const envWith = { ...env }
  if (process.env.DSH_BIN) {
    return {
      cmd: process.env.DSH_BIN,
      prefix: [],
      shell: true,
      env: envWith,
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
        env: { ...envWith, ELECTRON_RUN_AS_NODE: '1' },
        label: bin,
      }
    }
  }
  return { cmd: 'dsh', prefix: [], shell: false, env: envWith, label: 'dsh' }
}
const dshRuntime = resolveDsh()
const dshBin = dshRuntime.label

function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
}

async function dsh(args, timeout = 300_000) {
  const result = await execFileAsync(dshRuntime.cmd, [...dshRuntime.prefix, ...args], {
    cwd: root,
    env: dshRuntime.env,
    shell: dshRuntime.shell,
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

async function http(base, method, path, { body, headers = {} } = {}) {
  const h = { ...headers }
  if (cookieHeader && !('cookie' in h)) h.cookie = cookieHeader
  if (body !== undefined && !('content-type' in h)) h['content-type'] = 'application/json'
  const res = await fetch(`${base}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await res.text()
  let json
  try {
    json = text ? JSON.parse(text) : undefined
  } catch {
    json = undefined
  }
  return { status: res.status, headers: res.headers, text, json }
}

async function launchServer() {
  serverOutput = ''
  const port = await freePort()
  server = spawn(
    dshRuntime.cmd,
    [...dshRuntime.prefix, profile, '--no-open', '--port', String(port)],
    {
      cwd: root,
      env: dshRuntime.env,
      shell: dshRuntime.shell,
    },
  )
  const info = await waitForServer(server)
  const base = `http://127.0.0.1:${info.port}`
  console.log(`server: ${base}`)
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

async function main() {
  console.log(`dsh=${dshBin}\nprofile=${profile}\nsandbox=${sandbox}`)
  try {
    await mkdir(sandbox, { recursive: true })
    const version = await dsh(['--version'])
    check('dsh CLI available', /\d+\.\d+\.\d+/u.test(version), version.trim().split(/\r?\n/u).pop())

    await dsh([profile, '--from-default-profile', 'web', '--dump-config'])
    check('temp profile created under isolated DSH_HOME', existsSync(profileDir), profileDir)

    await dsh(['plugin', '--profile', profile, 'add', `link:${root}`])
    const composed = await dsh([profile, '--dump-config'])
    const pluginRows = [...composed.matchAll(/^\s*-\s+id:\s*([^\s#]+)/gmu)].map((m) => m[1])
    const hasGateway = pluginRows.includes('dsh-plugin-anicgate')
    const hasLegacyRows =
      pluginRows.includes('dsh-tool-gateway') || pluginRows.includes('dsh-tool-gateway-client')
    check('single-package plugin row resolved in composed profile', hasGateway)
    check('no legacy two-package rows in composed profile', !hasLegacyRows)

    if (!hasGateway) {
      const patch = join(profileDir, 'cordis.patch.yml')
      const existing = existsSync(patch) ? readFileSync(patch, 'utf8') : ''
      const addition = `
- insert:
    - id: dsh-plugin-anicgate
      name: dsh-plugin-anicgate
      config:
        enabled: true
        mode: scope-restrict
        bridge: { enabled: true, maxBodyBytes: 262144, timeoutMs: 60000 }
`
      await writeFile(patch, `${existing}\n${addition}\n`, 'utf8')
      console.log('  (fallback) wrote explicit cordis.patch.yml insert entry')
    }

    const { base, loginRes, setCookies } = await launchServer()
    check(
      'token login yields session cookie',
      cookieHeader.length > 0 || loginRes.status === 200,
      `status=${loginRes.status} cookies=${setCookies.length}`,
    )

    const status = await http(base, 'GET', '/api/tool-gateway/status')
    check(
      'GET /status 200 envelope',
      status.status === 200 && status.json?.ok === true,
      `status=${status.status}`,
    )
    const gw = status.json?.data?.gateway
    check(
      'real host capabilities detected (webServer + restrict)',
      gw?.capabilities?.webServer === true && gw?.capabilities?.restrict === true,
      JSON.stringify(gw?.capabilities ?? {}).slice(0, 160),
    )
    check(
      'sandbox default policy is progressive with token-savings projections',
      gw?.unmanagedPolicy === 'progressive' &&
        gw?.admissionPolicy === 'open' &&
        typeof status.json?.data?.pool?.baseTokenEstimate === 'number' &&
        typeof status.json?.data?.pool?.estimatedTokenSaved === 'number' &&
        typeof status.json?.data?.pool?.deferLoading === 'number',
      `policy=${gw?.unmanagedPolicy} admission=${gw?.admissionPolicy} baseTokens=${status.json?.data?.pool?.baseTokenEstimate} saved=${status.json?.data?.pool?.estimatedTokenSaved} defer=${status.json?.data?.pool?.deferLoading}`,
    )
    check('status carries etag', Boolean(status.headers.get('etag')))
    const status304 = await http(base, 'GET', '/api/tool-gateway/status', {
      headers: { 'if-none-match': status.headers.get('etag') ?? '' },
    })
    check('GET /status If-None-Match → 304', status304.status === 304)
    const diagnostics = await http(base, 'GET', '/api/tool-gateway/diagnostics')
    const diagData = diagnostics.json?.data
    check(
      'GET /diagnostics returns observability snapshot',
      diagnostics.status === 200 &&
        diagnostics.json?.ok === true &&
        typeof diagData?.version === 'string' &&
        Array.isArray(diagData?.errors) &&
        Array.isArray(diagData?.logs) &&
        Array.isArray(diagData?.steps?.recent) &&
        typeof diagData?.metrics === 'object',
      `status=${diagnostics.status} errors=${diagData?.errors?.length} logs=${diagData?.logs?.length} steps=${diagData?.steps?.recent?.length}`,
    )
    check(
      'responses carry x-request-id',
      /^[0-9a-f]{8}$/u.test(diagnostics.headers.get('x-request-id') ?? ''),
      diagnostics.headers.get('x-request-id') ?? 'missing',
    )
    // v1.28：面板产物必须包含诊断标签页与 /diagnostics 绑定，避免后端已就绪而 UI 未闭环
    const bundleText = existsSync(join(root, 'client.js'))
      ? readFileSync(join(root, 'client.js'), 'utf8')
      : ''
    check(
      'panel bundle exposes diagnostics tab and diagnostics API binding',
      bundleText.includes('gateway.tab.diagnostics') &&
        bundleText.includes('/api/tool-gateway/diagnostics'),
      `bundle=${bundleText.length}b`,
    )
    // v1.29：面板产物必须包含预设官方工具集常驻开关与会话徽标，避免后端能力已就绪而 UI 未闭环
    check(
      'panel bundle exposes preset toolset base switch and session badge',
      bundleText.includes('presetToolsetBaseEnabled') &&
        bundleText.includes('gateway.session.presetToolset') &&
        bundleText.includes('gateway.config.presetToolsetBase.note'),
      `bundle=${bundleText.length}b`,
    )

    const sessions = await http(base, 'GET', '/api/tool-gateway/sessions')
    check(
      'GET /sessions 200',
      sessions.status === 200 && Array.isArray(sessions.json?.data?.sessions),
      `count=${sessions.json?.data?.sessions?.length}`,
    )

    const pool = await http(base, 'GET', '/api/tool-gateway/pool?limit=500')
    check(
      'GET /pool 200 array',
      pool.status === 200 && Array.isArray(pool.json?.data),
      `count=${pool.json?.data?.length}`,
    )

    const poolPlugins = await http(base, 'GET', '/api/tool-gateway/pool/plugins')
    const catalog = poolPlugins.json?.data
    check(
      'GET /pool/plugins returns dynamic host catalog envelope',
      poolPlugins.status === 200 &&
        poolPlugins.json?.ok === true &&
        catalog &&
        typeof catalog.supported === 'boolean' &&
        Array.isArray(catalog.plugins) &&
        catalog.plugins.length >= 1 &&
        catalog.plugins.every(
          (p) =>
            typeof p.pluginId === 'string' &&
            p.pluginId.length > 0 &&
            p.title &&
            typeof p.toolCount === 'number',
        ) &&
        typeof catalog.unownedCount === 'number' &&
        !JSON.stringify(catalog).includes('C:\\\\Users') &&
        !JSON.stringify(catalog).includes('/Users/'),
      `supported=${catalog?.supported} plugins=${catalog?.plugins?.length} installed=${catalog?.hostPluginInstalled}`,
    )

    const workspaces = await http(base, 'GET', '/api/tool-gateway/workspaces')
    check(
      'GET /workspaces 200 list',
      workspaces.status === 200 && Array.isArray(workspaces.json?.data?.workspaces),
      `count=${workspaces.json?.data?.workspaces?.length}`,
    )
    const hostSync = workspaces.json?.data?.hostSync
    check(
      'GET /workspaces carries hostSync {supported,synced}',
      hostSync && typeof hostSync.supported === 'boolean' && typeof hostSync.synced === 'number',
      JSON.stringify(hostSync),
    )
    const gatewayStatus = status.json?.data?.gateway
    check(
      'capabilities expose agentPresets/workspaceRegistry probes',
      typeof gatewayStatus?.capabilities?.agentPresets === 'boolean' &&
        typeof gatewayStatus?.capabilities?.workspaceRegistry === 'boolean',
      JSON.stringify({
        agentPresets: gatewayStatus?.capabilities?.agentPresets,
        workspaceRegistry: gatewayStatus?.capabilities?.workspaceRegistry,
      }),
    )
    check(
      'status pool.plugins summarizes plugin groups',
      typeof status.json?.data?.pool?.plugins === 'number' && status.json.data.pool.plugins >= 1,
      `groups=${status.json?.data?.pool?.plugins}`,
    )
    const ownedEntries = (pool.json?.data ?? []).filter(
      (e) => typeof e.pluginId === 'string' && e.pluginId.length > 0,
    )
    check(
      'pool entries carry inferred plugin ownership',
      ownedEntries.length >= 1,
      `owned=${ownedEntries.length} first=${ownedEntries[0]?.name}:${ownedEntries[0]?.pluginId}`,
    )

    const auditQuery = await http(base, 'GET', '/api/tool-gateway/audit/query?limit=5')
    check(
      'GET /audit/query returns paged stats/facets envelope',
      auditQuery.status === 200 &&
        Array.isArray(auditQuery.json?.data?.items) &&
        typeof auditQuery.json?.data?.total === 'number' &&
        typeof auditQuery.json?.data?.stats?.stored === 'number' &&
        Array.isArray(auditQuery.json?.data?.facets?.kinds),
      `total=${auditQuery.json?.data?.total}`,
    )
    const auditExport = await http(base, 'GET', '/api/tool-gateway/audit/export?format=csv')
    check(
      'GET /audit/export?format=csv returns bounded downloadable CSV',
      auditExport.status === 200 &&
        auditExport.json?.data?.format === 'csv' &&
        typeof auditExport.json?.data?.content === 'string' &&
        auditExport.json.data.content.startsWith(
          'ts,time,kind,actor,tool,reasonCode,workspace,detail',
        ),
      `exported=${auditExport.json?.data?.exported}`,
    )

    const missingWs = await http(base, 'GET', '/api/tool-gateway/workspaces/w999')
    check(
      'GET /workspaces/w999 → 404 GW-E-612',
      missingWs.status === 404 && missingWs.json?.code === 'GW-E-612',
    )

    const forged = await http(base, 'PUT', '/api/tool-gateway/config', {
      body: {},
      headers: { origin: 'https://evil.example' },
    })
    check(
      'cross-origin write rejected 403 (host gate or bridge GW-E-606)',
      forged.status === 403 && (forged.text === 'forbidden' || forged.json?.code === 'GW-E-606'),
      `status=${forged.status} body=${forged.text.slice(0, 140)}`,
    )

    const noMatch = await http(base, 'POST', '/api/tool-gateway/unlock', {
      body: { tool: 'x' },
      headers: { 'x-dsh-tg-desktop': '1' },
    })
    check(
      'POST /unlock without session passes bridge (envelope)',
      noMatch.status === 200 && noMatch.json?.ok === true,
      JSON.stringify(noMatch.json ?? noMatch.text).slice(0, 140),
    )

    const tooLarge = await http(base, 'POST', '/api/tool-gateway/unlock', {
      body: { tool: 'x', pad: 'y'.repeat(300_000) },
      headers: { 'x-dsh-tg-desktop': '1' },
    })
    check(
      'oversized body → 413 GW-E-602',
      tooLarge.status === 413 && tooLarge.json?.code === 'GW-E-602',
    )

    const unknown = await http(base, 'GET', '/api/tool-gateway/workspaces/not-an-index')
    check(
      'unknown workspace subpath → 404 GW-E-612 (prefix handler)',
      unknown.status === 404 && unknown.json?.code === 'GW-E-612',
      `status=${unknown.status} body=${unknown.text.slice(0, 100)}`,
    )

    const cfg = await http(base, 'GET', '/api/tool-gateway/config')
    check(
      'GET /config 200 + revision etag',
      cfg.status === 200 && /^"\d+"$/u.test(cfg.headers.get('etag') ?? ''),
      cfg.headers.get('etag') ?? '',
    )
    check(
      'GET /config reports official configEditor persistence support',
      cfg.json?.data?.persistence?.supported === true,
      JSON.stringify(cfg.json?.data?.persistence),
    )
    check(
      'GET /config exposes progressive defaults (policy/discovery/autoBase/presetToolset)',
      cfg.json?.data?.config?.unmanagedPolicy === 'progressive' &&
        cfg.json?.data?.config?.admissionPolicy === 'open' &&
        cfg.json?.data?.config?.discoveryToolEnabled === true &&
        cfg.json?.data?.config?.autoBaseEnabled === true &&
        cfg.json?.data?.config?.presetToolsetBaseEnabled === true,
      `policy=${cfg.json?.data?.config?.unmanagedPolicy} admission=${cfg.json?.data?.config?.admissionPolicy} discovery=${cfg.json?.data?.config?.discoveryToolEnabled} autoBase=${cfg.json?.data?.config?.autoBaseEnabled} presetToolset=${cfg.json?.data?.config?.presetToolsetBaseEnabled}`,
    )
    const cfgNoMatch = await http(base, 'PUT', '/api/tool-gateway/config', {
      body: {},
      headers: { 'x-dsh-tg-desktop': '1' },
    })
    check(
      'PUT /config without If-Match → 400 GW-E-601',
      cfgNoMatch.status === 400 && cfgNoMatch.json?.code === 'GW-E-601',
    )
    const cfgPut = await http(base, 'PUT', '/api/tool-gateway/config', {
      body: {},
      headers: { 'x-dsh-tg-desktop': '1', 'if-match': cfg.headers.get('etag') ?? '' },
    })
    check(
      'PUT /config with If-Match → 200 revision+1 + persisted via configEditor',
      cfgPut.status === 200 &&
        typeof cfgPut.json?.data?.revision === 'number' &&
        cfgPut.json?.data?.persistence?.persisted === true,
      `revision=${cfgPut.json?.data?.revision} persistence=${JSON.stringify(cfgPut.json?.data?.persistence)}`,
    )

    const cfgAfterHot = await http(base, 'GET', '/api/tool-gateway/config')
    check(
      'config hot reload completes and revision continues across configEditor reload',
      cfgAfterHot.status === 200 &&
        cfgAfterHot.json?.data?.persistence?.supported === true &&
        cfgAfterHot.json?.data?.revision === cfgPut.json?.data?.revision,
      `status=${cfgAfterHot.status} revision=${cfgAfterHot.json?.data?.revision} expected=${cfgPut.json?.data?.revision}`,
    )
    const cfgPersist = await http(base, 'PUT', '/api/tool-gateway/config', {
      body: { debounceMs: 321 },
      headers: {
        'x-dsh-tg-desktop': '1',
        'if-match': cfgAfterHot.headers.get('etag') ?? '',
      },
    })
    check(
      'PUT /config real value persisted to profile patch via configEditor',
      cfgPersist.status === 200 &&
        cfgPersist.json?.data?.config?.debounceMs === 321 &&
        cfgPersist.json?.data?.persistence?.persisted === true,
      `debounceMs=${cfgPersist.json?.data?.config?.debounceMs} persistence=${JSON.stringify(cfgPersist.json?.data?.persistence)}`,
    )
    const patchAfter = existsSync(join(profileDir, 'cordis.patch.yml'))
      ? readFileSync(join(profileDir, 'cordis.patch.yml'), 'utf8')
      : ''
    check(
      'profile cordis.patch.yml contains persisted debounceMs: 321',
      /debounceMs:\s*321\b/u.test(patchAfter),
      patchAfter.slice(-260).replace(/\s+/gu, ' '),
    )
    const cfgAfterPersist = await http(base, 'GET', '/api/tool-gateway/config')
    check(
      'GET /config after second hot reload keeps debounceMs=321 and monotonic revision',
      cfgAfterPersist.status === 200 &&
        cfgAfterPersist.json?.data?.config?.debounceMs === 321 &&
        cfgAfterPersist.json?.data?.revision === cfgPersist.json?.data?.revision,
      `revision=${cfgAfterPersist.json?.data?.revision} expected=${cfgPersist.json?.data?.revision} debounceMs=${cfgAfterPersist.json?.data?.config?.debounceMs}`,
    )

    // 生命周期闭环：完全停止并重启同一 profile 后配置仍生效
    await stopServer()
    const restarted = await launchServer()
    const cfgRestart = await http(restarted.base, 'GET', '/api/tool-gateway/config')
    check(
      'persisted config survives full server restart (debounceMs=321)',
      cfgRestart.status === 200 && cfgRestart.json?.data?.config?.debounceMs === 321,
      `status=${cfgRestart.status} debounceMs=${cfgRestart.json?.data?.config?.debounceMs}`,
    )
  } catch (err) {
    check(
      'sandbox run completed without exception',
      false,
      err instanceof Error ? err.message : String(err),
    )
  } finally {
    await stopServer()
    if (process.env.DSH_KEEP_SANDBOX === '1') {
      console.log(`kept sandbox: ${sandbox}`)
    } else {
      await rm(sandbox, { recursive: true, force: true }).catch(() => {})
    }
  }
  const failed = checks.filter((c) => !c.ok)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  if (failed.length > 0) {
    console.log(`--- server output tail ---\n${serverOutput.slice(-3000)}`)
    process.exit(1)
  }
}

await main()
