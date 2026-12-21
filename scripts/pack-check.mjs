#!/usr/bin/env node
// scripts/pack-check.mjs — 单包发布面检查（files / exports / 产物扫描 / 客户端体积上限，零外部依赖）
// 规范见 网关端规范 09 §5、16 §3.2。运行前需先 pnpm run build。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN_NAME = 'dsh-plugin-anicgate'
const failures = []
const checks = []
const ok = (name, detail = '') => checks.push(`${name}${detail ? ` (${detail})` : ''}`)
const fail = (msg) => failures.push(msg)
const toPosix = (p) => p.split(sep).join('/')

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.isFile()) out.push(full)
  }
  return out
}

const RUNTIME_DATA = /^(workspaces.*\.json|workspace-usage.*\.json|.*\.lock|.*\.corrupt\..*)$/u
const FORBIDDEN_CODE = [
  { re: /\beval\s*\(/u, label: 'eval(' },
  { re: /\bnew\s+Function\b/u, label: 'new Function' },
  { re: /dangerouslySetInnerHTML/u, label: 'dangerouslySetInnerHTML' },
  { re: /document\.write\s*\(/u, label: 'document.write(' },
]

function checkForbiddenText(file, text) {
  for (const { re, label } of FORBIDDEN_CODE) {
    if (re.test(text)) fail(`${file}: contains forbidden pattern ${label}`)
  }
  if (/node_modules[\\/]/u.test(text)) fail(`${file}: references node_modules path`)
  if (/\bworkspace:\*/u.test(text)) fail(`${file}: leaks workspace: protocol`)
  if (/(?:^|["'`])[A-Za-z]:\\\\/u.test(text)) fail(`${file}: contains absolute Windows path`)
}

const STANDARD_EXPORT_KEYS = new Set([
  '.',
  './package.json',
  './src/*',
  './client',
  './types',
  './typert',
  './remote',
  './cordis.patch.yml',
  './locale/*.json',
  './icon',
])
const REQUIRED_EXPORTS = ['.', './client', './types', './package.json', './locale/*.json', './icon']

// 单包纪律：根即插件包，不允许残留 workspace / 多包目录
if (existsSync(join(root, 'packages')))
  fail('single-package rule: packages/ directory must not exist')
if (existsSync(join(root, 'pnpm-workspace.yaml')))
  fail('single-package rule: pnpm-workspace.yaml must not exist')
if (existsSync(join(root, 'cordis.patch.yml'))) ok('single-package root layout')

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(join(root, 'dsh-plugin.json'), 'utf8'))
if (pkg.name !== PLUGIN_NAME) fail(`package.json name ${pkg.name} != ${PLUGIN_NAME}`)
if (pkg.private === true) fail('package.json must not be private (installable DSH plugin)')
if (manifest.name !== PLUGIN_NAME) fail(`manifest name ${manifest.name} != ${PLUGIN_NAME}`)
if (manifest.id !== pkg.name) fail(`manifest id ${manifest.id} != package name ${pkg.name}`)
if (manifest.version !== pkg.version)
  fail(`dsh-plugin.json version ${manifest.version} != package.json ${pkg.version}`)
if (manifest.manifestVersion !== '0.15')
  fail(`dsh-plugin.json manifestVersion must be "0.15", got ${String(manifest.manifestVersion)}`)

if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml')
  fail(`package.json dsh.bundle.patch must be ./cordis.patch.yml`)
if (pkg.dsh?.client?.platform !== 'web') fail('package.json dsh.client.platform must be web')
for (const dep of [
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-sidebar',
]) {
  if (!Array.isArray(pkg.dsh?.client?.inject) || !pkg.dsh.client.inject.includes(dep))
    fail(`package.json dsh.client.inject missing ${dep}`)
}
if (!pkg.exports?.['./client']) fail('package.json exports["./client"] is required')
if (!pkg.exports?.['./types']) fail('package.json exports["./types"] is required')
if (pkg.exports?.['./client'] && typeof pkg.exports['./client'] === 'object') {
  if (Object.hasOwn(pkg.exports['./client'], 'types'))
    fail('exports["./client"] must not declare types (client.js is a browser IIFE)')
}

// files 白名单：每项存在 & 不含运行时数据/源码映射/测试
for (const entry of pkg.files ?? []) {
  const full = join(root, entry)
  if (!existsSync(full)) fail(`files entry missing on disk: ${entry}`)
  if (RUNTIME_DATA.test(entry)) fail(`files must not include runtime data ${entry}`)
  if (entry.endsWith('.map')) fail(`files must not include source map ${entry}`)
}
for (const required of [
  'lib',
  'client.js',
  'dsh-plugin.json',
  'cordis.patch.yml',
  'README.md',
  'locale/en.json',
  'locale/zh.json',
  'icon.svg',
]) {
  if (!(pkg.files ?? []).includes(required)) fail(`files whitelist missing ${required}`)
  if (!existsSync(join(root, required))) fail(`required publish file missing: ${required}`)
}
for (const key of Object.keys(pkg.exports ?? {})) {
  if (!STANDARD_EXPORT_KEYS.has(key)) fail(`non-standard exports key ${key}`)
}
for (const key of REQUIRED_EXPORTS) {
  if (!Object.hasOwn(pkg.exports ?? {}, key)) fail(`exports missing standard key ${key}`)
}
for (const [key, target] of Object.entries(pkg.exports ?? {})) {
  if (typeof target === 'string') {
    if (target.includes('*')) {
      const slash = target.lastIndexOf('/')
      const dirRel = slash >= 0 ? target.slice(0, slash) : '.'
      const pattern = target.slice(slash + 1)
      const escaped = pattern
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
        .join('.*')
      const dirAbs = resolve(root, dirRel)
      const matches = existsSync(dirAbs)
        ? readdirSync(dirAbs, { withFileTypes: true }).filter(
            (e) => e.isFile() && new RegExp(`^${escaped}$`, 'u').test(e.name),
          )
        : []
      if (matches.length === 0) fail(`exports["${key}"] target pattern matches nothing: ${target}`)
      continue
    }
    if (!existsSync(join(root, target))) fail(`exports["${key}"] target missing: ${target}`)
    continue
  }
  for (const field of ['types', 'default']) {
    const value = target?.[field]
    if (typeof value === 'string' && !existsSync(join(root, value)))
      fail(`exports["${key}"].${field} target missing: ${value}`)
  }
}

// 官方展示元数据：locale meta 与自包含图标（DSH 插件管理页无需激活插件即可展示）
const localeDir = join(root, 'locale')
const localeFiles = existsSync(localeDir)
  ? readdirSync(localeDir).filter((f) => f.endsWith('.json'))
  : []
for (const required of ['en.json', 'zh.json']) {
  if (!localeFiles.includes(required)) fail(`locale/${required} is required for display metadata`)
}
for (const file of localeFiles) {
  const rel = `locale/${file}`
  const raw = readFileSync(join(localeDir, file), 'utf8')
  if (raw.includes('\u200b') || raw.includes('\ufeff'))
    fail(`${rel}: contains zero-width space or BOM`)
  try {
    const data = JSON.parse(raw)
    const title = data?.meta?.title
    const description = data?.meta?.description
    if (typeof title !== 'string' || title.trim() === '')
      fail(`${rel}: meta.title must be a non-empty string`)
    if (typeof description !== 'string' || description.trim() === '')
      fail(`${rel}: meta.description must be a non-empty string`)
    if (title && title.toLowerCase() === PLUGIN_NAME)
      fail(`${rel}: meta.title must be recognizable, not the package name`)
    const detail = data?.meta?.detail
    if (detail !== undefined) {
      if (typeof detail !== 'string' || detail.trim() === '' || /^(?:\/|[A-Za-z]:\\)/u.test(detail))
        fail(`${rel}: meta.detail must be a package-relative path`)
      else {
        const abs = resolve(root, detail)
        const rootAbs = resolve(root)
        if (!abs.startsWith(`${rootAbs}${sep}`))
          fail(`${rel}: meta.detail escapes the package root`)
        else if (!existsSync(abs) || !statSync(abs).isFile())
          fail(`${rel}: meta.detail target missing: ${detail}`)
        else if (statSync(abs).size > 1024 * 1024)
          fail(`${rel}: meta.detail exceeds 1 MiB: ${detail}`)
      }
    }
  } catch (err) {
    fail(`${rel}: invalid JSON (${err instanceof Error ? err.message : String(err)})`)
  }
}
const iconTarget = pkg.exports?.['./icon']
if (typeof iconTarget !== 'string') {
  fail('exports["./icon"] must point to an icon file')
} else {
  const iconAbs = resolve(root, iconTarget)
  if (!existsSync(iconAbs) || !statSync(iconAbs).isFile()) {
    fail(`icon target missing: ${iconTarget}`)
  } else if (statSync(iconAbs).size > 256 * 1024) {
    fail(`icon exceeds 256 KiB: ${iconTarget}`)
  } else {
    const ext = iconTarget.slice(iconTarget.lastIndexOf('.')).toLowerCase()
    if (!['.svg', '.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      fail(`icon format unsupported (svg/png/jpeg/webp): ${iconTarget}`)
    } else if (ext === '.svg') {
      const svg = readFileSync(iconAbs, 'utf8')
      if (!/<svg[\s>]/iu.test(svg) || !/xmlns=["']http:\/\/www\.w3\.org\/2000\/svg["']/u.test(svg))
        fail(`${iconTarget}: SVG must be self-contained with the SVG namespace`)
      if (!/viewBox=["'][^"']+["']/u.test(svg)) fail(`${iconTarget}: SVG must declare viewBox`)
      if (
        /<\s*(script|style|foreignObject|image|animate|animateTransform|animateMotion|set)\b/iu.test(
          svg,
        )
      )
        fail(`${iconTarget}: SVG contains prohibited active/external elements`)
      if (/\son[a-z]+\s*=/iu.test(svg)) fail(`${iconTarget}: SVG contains event handler attributes`)
      if (/<!ENTITY/iu.test(svg)) fail(`${iconTarget}: SVG must not declare entities`)
      if (/(?:href|xlink:href)\s*=\s*["']\s*(?:[a-z]+:|javascript:)/iu.test(svg))
        fail(`${iconTarget}: SVG must not reference external resources`)
      const urls = [...svg.matchAll(/url\(\s*['"]?([^)'"]+)/giu)].map((m) => m[1].trim())
      if (urls.some((u) => !u.startsWith('#')))
        fail(`${iconTarget}: SVG url() references must be local fragments`)
    } else {
      const bytes = readFileSync(iconAbs)
      const magicOk =
        ext === '.png'
          ? bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
          : ext === '.webp'
            ? bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
              bytes.subarray(8, 12).toString('latin1') === 'WEBP'
            : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      if (!magicOk) fail(`${iconTarget}: icon bytes do not match declared image format`)
    }
  }
}
for (const [facetName, facet] of Object.entries(manifest.facets ?? {})) {
  const entry = facet?.entry
  if (typeof entry === 'string' && !existsSync(join(root, entry)))
    fail(`manifest facets.${facetName}.entry missing: ${entry}`)
}
const componentEntry = manifest.contributes?.['x-components']?.[0]?.entry
if (componentEntry !== PLUGIN_NAME)
  fail(`manifest x-components[0].entry ${String(componentEntry)} != package name ${PLUGIN_NAME}`)
const ns = manifest.contributes?.['x-tool-namespaces']?.[0]?.serverName
if (ns !== PLUGIN_NAME)
  fail(`manifest x-tool-namespaces[0].serverName ${String(ns)} != package name ${PLUGIN_NAME}`)

// 单层 bundle 补丁：只允许一行 id，必须与包名一致，禁止遗留双包行
const patchText = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
const patchIds = [...patchText.matchAll(/^\s*-\s+id:\s*([^\s#]+)/gmu)].map((m) => m[1])
if (patchIds.length !== 1 || patchIds[0] !== PLUGIN_NAME) {
  fail(
    `cordis.patch.yml must contain exactly one row id=${PLUGIN_NAME}, got [${patchIds.join(', ')}]`,
  )
}
if (/dsh-tool-gateway-client|^\s*-\s+id:\s*dsh-tool-gateway\s*$/mu.test(patchText))
  fail('cordis.patch.yml still contains legacy gateway/client ids')
ok('manifest/files/exports/bundle', `v${pkg.version}`)

// 宿主 lib 产物扫描
const libDir = join(root, 'lib')
const libEntries = ['index.js', 'contracts.js', 'index.d.ts', 'contracts.d.ts']
for (const f of libEntries) {
  if (!existsSync(join(libDir, f))) fail(`build artifact missing lib/${f}`)
}
for (const file of walk(libDir)) {
  const rel = toPosix(relative(root, file))
  const inner = relative(libDir, file)
  if (RUNTIME_DATA.test(inner)) fail(`${rel}: runtime data leaked into publish surface`)
  if (file.endsWith('.map')) fail(`${rel}: source map leaked into lib`)
  if (inner.startsWith('client-bundle')) fail(`${rel}: intermediate bundle leaked into lib`)
}
for (const file of walk(libDir).filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(file, 'utf8')
  const rel = toPosix(relative(root, file))
  checkForbiddenText(rel, text)
  // 允许对 peer 宿主包的外部 import；剥离后仍出现 @deepseek-ai/ 说明误打包
  const stripped = text.replace(
    /^import\s+[^\n]*from\s+["']@deepseek-ai\/[a-z0-9-]+["'];?\s*$/gmu,
    '',
  )
  if (stripped.includes('@deepseek-ai/')) fail(`${rel}: bundled host package code detected`)
  if (
    text.includes('react.production') ||
    text.includes('ReactDOM') ||
    text.includes('react/jsx-runtime')
  )
    fail(`${rel}: host bundle leaks/bundles React runtime`)
  if (text.includes('window.__ModuleLoader__'))
    fail(`${rel}: browser client code leaked into host lib`)
}
ok('host lib artifacts scan')

// 浏览器 client.js 扫描
const clientJsPath = join(root, 'client.js')
if (!existsSync(clientJsPath)) {
  fail('client.js missing (run build first)')
} else {
  const buf = readFileSync(clientJsPath)
  const text = buf.toString('utf8')
  const kb = buf.length / 1024
  if (buf.length > 320 * 1024) fail(`client.js: ${kb.toFixed(1)} KB exceeds 320 KB budget`)
  if (!text.includes('window.__ModuleLoader__.load'))
    fail('client.js: missing ModuleLoader.load registration')
  if (!new RegExp(`id:\\s*['"]${PLUGIN_NAME}['"]`, 'u').test(text))
    fail('client.js: loader id must equal package name')
  if (/id:\s*['"]dsh-tool-gateway-client['"]/u.test(text))
    fail('client.js: legacy loader id dsh-tool-gateway-client leaked')
  if (!/factory\(require\)/u.test(text) || !/require\(['"]react['"]\)/u.test(text))
    fail('client.js: factory must receive React via require("react")')
  if ((text.match(/require\(['"]react['"]\)/gu) ?? []).length !== 1)
    fail('client.js: React must be required exactly once (host-provided)')
  if (!text.includes('__DSH_PLUGIN_ANICGATE__')) fail('client.js: bundle IIFE global missing')
  if (/@deepseek-ai\//u.test(text))
    fail('client.js: must not reference @deepseek-ai/ runtime packages')
  if (/^\s*(?:import|export)\s/mu.test(text))
    fail('client.js: must not contain static ESM import/export statements')
  if (/react\.production|react\.development|ReactDOM|react\/jsx-runtime/u.test(text))
    fail('client.js: bundles a React runtime')
  if (/sourceMappingURL=/u.test(text)) fail('client.js: sourceMappingURL leaked')
  checkForbiddenText('client.js', text)
  ok('client.js scan', `${kb.toFixed(1)} KB / 320 KB`)
}

// Cordis 插件入口四件套纪律：仅 name / inject / Config / apply，禁止 default 导出与测试便利导出
const ENTRY_EXPORTS = ['Config', 'apply', 'inject', 'name']
async function checkEntrySurfaces() {
  const entry = join(root, 'lib/index.js')
  if (!existsSync(entry)) {
    fail('lib/index.js missing; cannot verify entry surface')
    return
  }
  try {
    const mod = await import(`${pathToFileURL(entry).href}?t=${Date.now()}`)
    const keys = Object.keys(mod).sort()
    if (JSON.stringify(keys) !== JSON.stringify(ENTRY_EXPORTS)) {
      fail(`entry exports must be exactly [${ENTRY_EXPORTS.join(',')}] (got [${keys.join(',')}])`)
    }
    if (Object.hasOwn(mod, 'default')) fail('entry must not export default')
    if (typeof mod.apply !== 'function') fail('entry apply must be a function')
    if (mod.name !== PLUGIN_NAME) fail(`entry name ${String(mod.name)} != ${PLUGIN_NAME}`)
    if (!Array.isArray(mod.inject) || JSON.stringify(mod.inject) !== JSON.stringify(['tools']))
      fail(`entry inject must be ["tools"], got ${JSON.stringify(mod.inject)}`)
    if (typeof mod.Config !== 'function' && typeof mod.Config !== 'object') {
      fail('entry Config schema missing')
    }
    const schemaKeys = Object.keys(mod.Config?.dict ?? {})
    if (!schemaKeys.includes('bridge')) fail('entry Config schema missing nested bridge field')
    const bridgeKeys = Object.keys(mod.Config?.dict?.bridge?.dict ?? {})
    for (const field of [
      'enabled',
      'maxBodyBytes',
      'timeoutMs',
      'writeRatePerSec',
      'writeRateBurst',
      'readRatePerSec',
      'readRateBurst',
    ]) {
      if (!bridgeKeys.includes(field)) fail(`entry Config schema bridge missing field ${field}`)
    }
    ok('host entry surface', keys.join(','))
  } catch (err) {
    fail(`entry import failed: ${err instanceof Error ? err.message : String(err)}`)
  }
  const contracts = join(root, 'lib/contracts.js')
  if (existsSync(contracts)) {
    try {
      const mod = await import(`${pathToFileURL(contracts).href}?t=${Date.now()}`)
      if (mod.API_VERSION !== pkg.version)
        fail(`contracts API_VERSION ${String(mod.API_VERSION)} != package version ${pkg.version}`)
      ok('contracts surface', `API_VERSION=${String(mod.API_VERSION)}`)
    } catch (err) {
      fail(`contracts import failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}
await checkEntrySurfaces()

if (failures.length > 0) {
  console.error('pack:check FAILED')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(`pack:check passed (${checks.length} groups)`)
for (const c of checks) console.log(`  ✓ ${c}`)
