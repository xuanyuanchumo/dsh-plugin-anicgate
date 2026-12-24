#!/usr/bin/env node
// scripts/verify-real.mjs — 真机集成验证：真实 DSH 桌面运行时（0.3.0-rc.5+）+ 隔离 DSH_HOME 的完整 web profile
// 覆盖：插件组合顺序、真实宿主能力探测、gateway_status 工具注册（output 契约）、客户端模块下发、配置覆盖、卸载清理。
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const suffix = `${process.pid}-${Date.now().toString(36)}`
const profile = `dsh-anicgate-real-${suffix}`
const sandbox = await mkdtemp(join(tmpdir(), 'dsh-anicgate-real-'))
const env = { ...process.env, DSH_HOME: join(sandbox, 'home') }
const profileDir = join(env.DSH_HOME, 'profiles', profile)
const checks = []
let server
let serverOutput = ''
let cookieHeader = ''
const realUserStore = join(homedir(), '.dsh', 'tool-gateway', 'workspaces.json')
const realUserStoreBefore = existsSync(realUserStore) ? statSync(realUserStore).mtimeMs : null

function resolveDsh() {
  if (process.env.DSH_BIN)
    return { cmd: process.env.DSH_BIN, prefix: [], shell: true, label: process.env.DSH_BIN }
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
      return {
        cmd: exe,
        prefix: ['--expose-internals', cli],
        shell: false,
        label: bin,
        env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      }
    }
  }
  return { cmd: 'dsh', prefix: [], shell: false, label: 'dsh', env }
}
const runtime = resolveDsh()
runtime.env = runtime.env ?? env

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

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function main() {
  console.log(`dsh=${runtime.label}\nprofile=${profile}\nsandbox=${sandbox}`)
  try {
    // 0. 构建产物存在（真机加载的是产物而非 src）
    check('lib/index.js built', existsSync(join(root, 'lib', 'index.js')))
    check('client.js built', existsSync(join(root, 'client.js')))
    // v1.28：真机下发的前端产物需包含诊断标签页与 /diagnostics 绑定
    const bundleText = existsSync(join(root, 'client.js'))
      ? readFileSync(join(root, 'client.js'), 'utf8')
      : ''
    check(
      'client.js bundle exposes diagnostics tab and diagnostics API binding',
      bundleText.includes('gateway.tab.diagnostics') &&
        bundleText.includes('/api/tool-gateway/diagnostics'),
      `bundle=${bundleText.length}b`,
    )
    const versionOut = await dsh(['--version'])
    const hostVersion =
      /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/u.exec(
        versionOut.replace(/^\[[^\n]*\n/gmu, ''),
      )?.[1] ?? ''
    check('real DSH desktop CLI reachable', hostVersion.length > 0, hostVersion)

    await dsh([profile, '--from-default-profile', 'web', '--dump-config'])
    await dsh(['plugin', '--profile', profile, 'add', `link:${root}`])
    const composed = await dsh([profile, '--dump-config'])
    const pluginRows = [...composed.matchAll(/^\s*-\s+id:\s*([^\s#]+)/gmu)].map((m) => m[1])
    const pluginIdx = composed.indexOf('dsh-plugin-anicgate')
    check(
      'composed profile resolves single-package plugin dsh-plugin-anicgate',
      pluginIdx >= 0 && pluginRows.includes('dsh-plugin-anicgate'),
      `idx@${pluginIdx} rows=${pluginRows.length}`,
    )
    check(
      'no legacy two-package rows in composed profile',
      !pluginRows.includes('dsh-tool-gateway') && !pluginRows.includes('dsh-tool-gateway-client'),
    )

    // 真机配置覆盖：单层单包配置，开启可选 gateway_status 与内嵌 bridge 写路径
    const patchPath = join(profileDir, 'cordis.patch.yml')
    await writeFile(
      patchPath,
      `- id: dsh-plugin-anicgate
  config:
    enabled: true
    mode: scope-restrict
    unmanagedPolicy: progressive
    admissionPolicy: open
    discoveryToolEnabled: true
    autoBaseEnabled: true
    presetToolsetBaseEnabled: true
    statusToolEnabled: true
    workspace:
      enabled: true
      applyMode: next-session
    bridge:
      enabled: true
      maxBodyBytes: 262144
      timeoutMs: 60000
      writeRatePerSec: 50
      writeRateBurst: 100
`,
      'utf8',
    )
    const patched = await dsh([profile, '--dump-config'])
    check(
      'profile patch overrides single-package config (statusToolEnabled + workspace + bridge)',
      patched.includes('statusToolEnabled: true') &&
        patched.includes('applyMode: next-session') &&
        patched.includes('writeRatePerSec: 50'),
    )

    const port = await freePort()
    server = spawn(runtime.cmd, [...runtime.prefix, profile, '--no-open', '--port', String(port)], {
      cwd: root,
      env: runtime.env,
      shell: runtime.shell,
    })
    const info = await waitForServer(server)
    const base = `http://127.0.0.1:${info.port}`
    const login = await fetch(info.url, { redirect: 'manual' })
    const setCookies =
      typeof login.headers.getSetCookie === 'function' ? login.headers.getSetCookie() : []
    cookieHeader = setCookies
      .map((c) => c.split(';')[0])
      .filter(Boolean)
      .join('; ')
    check(
      'web server boots with real host + token login',
      cookieHeader.length > 0,
      `port=${info.port}`,
    )
    check(
      'no plugin load errors in server output',
      !/dsh-plugin-anicgate[^\n]*(error|failed|exception)/iu.test(serverOutput),
    )

    // 1. 宿主能力探测（真实 host services）
    const status = await http(base, 'GET', '/api/tool-gateway/status')
    const gw = status.json?.data?.gateway
    const caps = gw?.capabilities ?? {}
    check('GET /status served by real host', status.status === 200 && status.json?.ok === true)
    const diagnostics = await http(base, 'GET', '/api/tool-gateway/diagnostics')
    const diagData = diagnostics.json?.data
    check(
      'GET /diagnostics returns observability snapshot on real host',
      diagnostics.status === 200 &&
        diagnostics.json?.ok === true &&
        diagData?.version === '1.31.0' &&
        Array.isArray(diagData?.errors) &&
        Array.isArray(diagData?.logs) &&
        Array.isArray(diagData?.steps?.recent) &&
        typeof diagData?.metrics === 'object',
      `status=${diagnostics.status} errors=${diagData?.errors?.length} logs=${diagData?.logs?.length}`,
    )
    check(
      'responses carry x-request-id',
      /^[0-9a-f]{8}$/u.test(diagnostics.headers.get('x-request-id') ?? ''),
      diagnostics.headers.get('x-request-id') ?? 'missing',
    )
    const EXPECTED_VERSION = '1.31.0'
    check(
      `gateway version/apiVersion = ${EXPECTED_VERSION}`,
      gw?.version === EXPECTED_VERSION && gw?.apiVersion === EXPECTED_VERSION,
      `${gw?.version}/${gw?.apiVersion}`,
    )
    const requiredCaps = [
      'restrict',
      'guard',
      'preExecute',
      'toolsChange',
      'preStep',
      'getAll',
      'webServer',
    ]
    check(
      'real host capability probe sees all required DSH 0.3 abilities',
      requiredCaps.every((k) => caps[k] === true),
      JSON.stringify({ ...caps, workingDirectory: caps.workingDirectory }),
    )
    check(
      'gateway healthy (not degraded) on real host',
      gw?.degraded === false,
      `degraded=${String(gw?.degraded)}`,
    )
    check(
      'real host runs progressive policy with token-savings projections',
      gw?.unmanagedPolicy === 'progressive' &&
        gw?.admissionPolicy === 'open' &&
        typeof status.json?.data?.pool?.baseTokenEstimate === 'number' &&
        typeof status.json?.data?.pool?.estimatedTokenSaved === 'number' &&
        (status.json?.data?.pool?.estimatedTokenSaved ?? 0) > 0 &&
        typeof status.json?.data?.pool?.deferLoading === 'number',
      `policy=${gw?.unmanagedPolicy} admission=${gw?.admissionPolicy} baseTokens=${status.json?.data?.pool?.baseTokenEstimate} saved=${status.json?.data?.pool?.estimatedTokenSaved} defer=${status.json?.data?.pool?.deferLoading}`,
    )

    // 2. 可选 gateway_status 工具通过 0.3 output 契约注册成功并进入工具池
    await sleep(600)
    const pool = await http(base, 'GET', '/api/tool-gateway/pool?limit=500')
    const names = (pool.json?.data ?? []).map((e) => e.name)
    check(
      'gateway_status registered into real tool pool',
      names.includes('gateway_status'),
      `pool=${names.length} [${names.slice(0, 8).join(', ')}]`,
    )
    check(
      'gateway_tools discovery entry registered with progressive policy',
      names.includes('gateway_tools') &&
        (pool.json?.data ?? []).find((e) => e.name === 'gateway_tools')?.available === true,
      `pool=${names.length} [${names.slice(0, 8).join(', ')}]`,
    )
    check('pool exposes real host tool metadata', names.length >= 3, names.slice(0, 6).join(','))
    check(
      'real host exposes agentPresets and workspaceRegistry capabilities',
      caps?.agentPresets === true && caps?.workspaceRegistry === true,
      JSON.stringify({
        agentPresets: caps?.agentPresets,
        workspaceRegistry: caps?.workspaceRegistry,
      }),
    )
    const entries = pool.json?.data ?? []
    const ownedNames = entries.filter(
      (e) => typeof e.pluginId === 'string' && e.pluginId.length > 0,
    )
    const distinctPlugins = [...new Set(ownedNames.map((e) => e.pluginId))]
    const statusTool = entries.find((e) => e.name === 'gateway_status')
    check(
      'pool entries carry inferred plugin ownership',
      ownedNames.length >= 2 &&
        distinctPlugins.length >= 2 &&
        statusTool?.pluginId === 'dsh-plugin-anicgate',
      `owned=${ownedNames.length} plugins=${distinctPlugins.slice(0, 8).join(',')}`,
    )
    check(
      'status pool.plugins counts distinct plugin groups',
      typeof status.json?.data?.pool?.plugins === 'number' && status.json.data.pool.plugins >= 2,
      `groups=${status.json?.data?.pool?.plugins}`,
    )
    const poolPlugins = await http(base, 'GET', '/api/tool-gateway/pool/plugins')
    const catalog = poolPlugins.json?.data
    const selfPlugin = catalog?.plugins?.find((p) => p.pluginId === 'dsh-plugin-anicgate')
    check(
      'GET /pool/plugins dynamically resolves installed host plugin metadata',
      poolPlugins.status === 200 &&
        catalog?.supported === true &&
        catalog.hostPluginTotal > 0 &&
        Array.isArray(catalog.plugins) &&
        catalog.plugins.length >= 2 &&
        selfPlugin?.installed === true &&
        selfPlugin?.origin === 'installed' &&
        selfPlugin?.version === EXPECTED_VERSION &&
        selfPlugin?.toolCount >= 1 &&
        !JSON.stringify(catalog).includes('C:\\\\Users') &&
        !JSON.stringify(catalog).includes('/Users/'),
      `total=${catalog?.hostPluginTotal} installed=${catalog?.hostPluginInstalled} self=${JSON.stringify(selfPlugin && { origin: selfPlugin.origin, version: selfPlugin.version, tools: selfPlugin.toolCount })}`,
    )
    const wsList = await http(base, 'GET', '/api/tool-gateway/workspaces')
    check(
      'GET /workspaces returns {workspaces,hostSync} envelope with host sync supported',
      wsList.status === 200 &&
        Array.isArray(wsList.json?.data?.workspaces) &&
        wsList.json?.data?.hostSync?.supported === true &&
        typeof wsList.json?.data?.hostSync?.synced === 'number',
      JSON.stringify(wsList.json?.data?.hostSync),
    )
    check(
      'gateway_status is an available internal status tool (unmanaged by plugin manifests)',
      statusTool?.available === true && statusTool?.managed === false,
      JSON.stringify(statusTool ?? {}).slice(0, 160),
    )
    const discoveryTool = entries.find((e) => e.name === 'gateway_tools')
    check(
      'gateway_tools is dynamically inferred/tagged in progressive mode',
      discoveryTool?.available === true &&
        discoveryTool?.managed === false &&
        discoveryTool?.inferred === true &&
        Array.isArray(discoveryTool?.tags),
      JSON.stringify(
        discoveryTool && {
          managed: discoveryTool.managed,
          inferred: discoveryTool.inferred,
          tags: discoveryTool.tags,
        },
      ),
    )

    // 3. 配置信封反映 profile patch
    const cfg = await http(base, 'GET', '/api/tool-gateway/config')
    const cfgData = cfg.json?.data ?? {}
    check(
      'GET /config reflects real profile patch + revision + nested bridge',
      cfgData.revision === 1 &&
        cfgData.config?.statusToolEnabled === true &&
        cfgData.config?.unmanagedPolicy === 'progressive' &&
        cfgData.config?.admissionPolicy === 'open' &&
        cfgData.config?.discoveryToolEnabled === true &&
        cfgData.config?.autoBaseEnabled === true &&
        cfgData.config?.presetToolsetBaseEnabled === true &&
        cfgData.config?.workspace?.applyMode === 'next-session' &&
        cfgData.config?.bridge?.writeRatePerSec === 50 &&
        cfgData.config?.bridge?.maxBodyBytes === 262144,
      `rev=${cfgData.revision} mode=${cfgData.config?.mode} bridgeWrite=${cfgData.config?.bridge?.writeRatePerSec}`,
    )
    check(
      'GET /config exposes official configEditor persistence support',
      cfgData.persistence?.supported === true,
      JSON.stringify(cfgData.persistence),
    )
    const put = await http(base, 'PUT', '/api/tool-gateway/config', {
      body: { ...cfgData.config, maxActiveTools: 55 },
      headers: { 'x-dsh-tg-desktop': '1', 'if-match': String(cfgData.revision) },
    })
    const newRev = put.json?.data?.revision
    check(
      'PUT /config updates live config revision and persists via configEditor',
      put.status === 200 && newRev === 2 && put.json?.data?.persistence?.persisted === true,
      `rev=${newRev} persistence=${JSON.stringify(put.json?.data?.persistence)}`,
    )
    const conflict = await http(base, 'PUT', '/api/tool-gateway/config', {
      body: { ...cfgData.config, maxActiveTools: 56 },
      headers: { 'x-dsh-tg-desktop': '1', 'if-match': '1' },
    })
    check(
      'stale If-Match → 409 GW-E-605',
      conflict.status === 409 && conflict.json?.code === 'GW-E-605',
    )

    // 4. 审计事件可读且含降级/配置类事件
    const audit = await http(base, 'GET', '/api/tool-gateway/audit?limit=50')
    check('GET /audit returns event list', audit.status === 200 && Array.isArray(audit.json?.data))
    const auditConfig = await http(base, 'GET', '/api/tool-gateway/audit?limit=50&kind=config')
    check(
      'audit kind filter accepts config events',
      auditConfig.status === 200 && Array.isArray(auditConfig.json?.data),
    )
    const auditQuery = await http(
      base,
      'GET',
      '/api/tool-gateway/audit/query?kind=config&limit=10&order=desc',
    )
    const aq = auditQuery.json?.data
    check(
      'GET /audit/query returns filtered server-side page with stats/facets',
      auditQuery.status === 200 &&
        Array.isArray(aq?.items) &&
        aq.items.every((e) => String(e.kind).startsWith('config')) &&
        typeof aq?.total === 'number' &&
        typeof aq?.stats?.stored === 'number' &&
        Array.isArray(aq?.facets?.kinds),
      `total=${aq?.total} stored=${aq?.stats?.stored}`,
    )
    const auditExport = await http(
      base,
      'GET',
      '/api/tool-gateway/audit/export?format=csv&kind=config',
    )
    const ae = auditExport.json?.data
    check(
      'GET /audit/export?format=csv returns bounded sanitized CSV',
      auditExport.status === 200 &&
        ae?.format === 'csv' &&
        typeof ae?.content === 'string' &&
        ae.content.startsWith('ts,time,kind,actor,tool,reasonCode,workspace,detail') &&
        ae.exported <= 5000 &&
        typeof ae.truncated === 'boolean',
      `exported=${ae?.exported} total=${ae?.total}`,
    )
    const auditBadExport = await http(base, 'GET', '/api/tool-gateway/audit/export?format=xml')
    check(
      'GET /audit/export rejects invalid format with 400 GW-E-601',
      auditBadExport.status === 400 && auditBadExport.json?.code === 'GW-E-601',
    )

    // 5. 客户端模块由宿主页面装配（模块清单包含插件 id）
    const html = await http(base, 'GET', '/', { raw: true })
    const pageText = html.text ?? ''
    let moduleSeen = pageText.includes('dsh-plugin-anicgate')
    if (!moduleSeen) {
      // 回退：检查宿主公开的模块清单/客户端入口的常见路径
      for (const probe of [
        '/dsh/client-modules.json',
        '/client-modules.json',
        '/api/client/modules',
        '/modules.json',
      ]) {
        const res = await http(base, 'GET', probe, { raw: true })
        if (res.status === 200 && res.text.includes('dsh-plugin-anicgate')) {
          moduleSeen = true
          break
        }
      }
    }
    check(
      'host page/module manifest references dsh-plugin-anicgate',
      moduleSeen,
      `htmlBytes=${pageText.length}`,
    )

    // 6. 隔离性：验证使用临时 DSH_HOME，不触碰用户真实 ~/.dsh 数据
    const realUserStoreAfter = existsSync(realUserStore) ? statSync(realUserStore).mtimeMs : null
    check(
      'isolated DSH_HOME keeps real user workspace store untouched',
      env.DSH_HOME.startsWith(tmpdir()) && realUserStoreBefore === realUserStoreAfter,
      `${env.DSH_HOME}`,
    )
  } catch (err) {
    check(
      'real verification completed without exception',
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
  console.log(`\n${checks.length - failed.length}/${checks.length} real-machine checks passed`)
  if (failed.length > 0) {
    console.log(`--- server output tail ---\n${serverOutput.slice(-3000)}`)
    process.exit(1)
  }
}

await main()
