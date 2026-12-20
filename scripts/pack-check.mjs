#!/usr/bin/env node
// scripts/pack-check.mjs — 发布面检查（files / exports / 产物扫描 / 客户端体积上限，零外部依赖）
// 规范见 网关端规范 09 §5、16 §3.2。运行前需先 pnpm -r build。
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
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
])

function checkPackage(name, expectations) {
  const dir = join(root, 'packages', name)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const manifest = JSON.parse(readFileSync(join(dir, 'dsh-plugin.json'), 'utf8'))
  if (manifest.version !== pkg.version)
    fail(`${name}: dsh-plugin.json version ${manifest.version} != package.json ${pkg.version}`)
  if (manifest.id !== pkg.name)
    fail(`${name}: manifest id ${manifest.id} != package name ${pkg.name}`)

  // files 白名单：每项存在 & 不含运行时数据/源码映射/测试
  for (const entry of pkg.files ?? []) {
    const full = join(dir, entry)
    if (!existsSync(full)) fail(`${name}: files entry missing on disk: ${entry}`)
    if (RUNTIME_DATA.test(entry)) fail(`${name}: files must not include runtime data ${entry}`)
    if (entry.endsWith('.map')) fail(`${name}: files must not include source map ${entry}`)
  }
  for (const required of expectations.requiredFiles) {
    if (!(pkg.files ?? []).includes(required)) fail(`${name}: files whitelist missing ${required}`)
    if (!existsSync(join(dir, required)))
      fail(`${name}: required publish file missing: ${required}`)
  }
  // exports 仅允许官方标准键集合（禁止为局部用途自造子路径）
  for (const key of Object.keys(pkg.exports ?? {})) {
    if (!STANDARD_EXPORT_KEYS.has(key)) fail(`${name}: non-standard exports key ${key}`)
  }
  // exports 目标存在
  for (const [key, target] of Object.entries(pkg.exports ?? {})) {
    const targetPath = typeof target === 'string' ? target : target.default
    if (typeof targetPath === 'string') {
      const full = join(dir, targetPath)
      if (!existsSync(full)) fail(`${name}: exports["${key}"] target missing: ${targetPath}`)
    }
  }
  // manifest facets 引用路径存在
  for (const [facetName, facet] of Object.entries(manifest.facets ?? {})) {
    const entry = facet?.entry
    if (typeof entry === 'string' && !existsSync(join(dir, entry))) {
      fail(`${name}: manifest facets.${facetName}.entry missing: ${entry}`)
    }
  }
  // 运行时数据文件不得出现在 lib
  for (const file of walk(join(dir, 'lib'))) {
    const rel = toPosix(relative(root, file))
    if (RUNTIME_DATA.test(relative(join(dir, 'lib'), file)))
      fail(`${rel}: runtime data leaked into publish surface`)
    if (file.endsWith('.map')) fail(`${rel}: source map leaked into lib`)
    if (relative(join(dir, 'lib'), file).startsWith('client-bundle'))
      fail(`${rel}: intermediate bundle must stay out of lib publish surface`)
  }
  ok(`${name} manifest/files/exports`, `v${pkg.version}`)
}

checkPackage('gateway', {
  requiredFiles: ['lib', 'dsh-plugin.json', 'cordis.patch.yml', 'README.md'],
})
checkPackage('client', { requiredFiles: ['lib', 'client.js', 'dsh-plugin.json', 'README.md'] })

// gateway 产物扫描
const gwLib = join(root, 'packages/gateway/lib')
const gwEntries = ['index.js', 'contracts.js', 'index.d.ts', 'contracts.d.ts']
for (const f of gwEntries) {
  if (!existsSync(join(gwLib, f))) fail(`gateway: build artifact missing lib/${f}`)
}
for (const file of walk(gwLib).filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(file, 'utf8')
  const rel = toPosix(relative(root, file))
  checkForbiddenText(rel, text)
  // 允许对 peer 宿主包的外部 import；剥离后仍出现 @deepseek-ai/ 说明误打包
  const stripped = text.replace(
    /^import\s+[^\n]*from\s+["']@deepseek-ai\/[a-z0-9-]+["'];?\s*$/gmu,
    '',
  )
  if (stripped.includes('@deepseek-ai/')) fail(`${rel}: bundled host package code detected`)
  if (text.includes('react.production') || text.includes('ReactDOM'))
    fail(`${rel}: bundles React runtime`)
}
ok('gateway artifacts scan')

// client 产物扫描
const clientDir = join(root, 'packages/client')
const clientJsPath = join(clientDir, 'client.js')
if (!existsSync(clientJsPath)) {
  fail('client: client.js missing (run build first)')
} else {
  const buf = readFileSync(clientJsPath)
  const text = buf.toString('utf8')
  const kb = buf.length / 1024
  if (buf.length > 320 * 1024) fail(`client.js: ${kb.toFixed(1)} KB exceeds 320 KB budget`)
  if (!text.includes('window.__ModuleLoader__.load'))
    fail('client.js: missing ModuleLoader.load registration')
  if (!/id:\s*['"]dsh-tool-gateway-client['"]/u.test(text)) fail('client.js: loader id mismatch')
  if (!/factory\(require\)/u.test(text) || !/require\(['"]react['"]\)/u.test(text))
    fail('client.js: factory must receive React via require("react")')
  if ((text.match(/require\(['"]react['"]\)/gu) ?? []).length !== 1)
    fail('client.js: React must be required exactly once (host-provided)')
  if (!text.includes('__DSH_TOOL_GATEWAY_CLIENT__')) fail('client.js: bundle IIFE global missing')
  if (/@deepseek-ai\//u.test(text))
    fail('client.js: must not reference @deepseek-ai/ runtime packages')
  if (/^\s*(?:import|export)\s/mu.test(text))
    fail('client.js: must not contain static ESM import/export statements')
  if (/react\.production|react\.development|ReactDOM/u.test(text))
    fail('client.js: bundles a React runtime')
  if (/sourceMappingURL=/u.test(text)) fail('client.js: sourceMappingURL leaked')
  checkForbiddenText('packages/client/client.js', text)
  ok('client.js scan', `${kb.toFixed(1)} KB / 320 KB`)
}
const clientLib = join(root, 'packages/client/lib')
for (const f of ['index.js', 'index.d.ts']) {
  if (!existsSync(join(clientLib, f))) fail(`client: build artifact missing lib/${f}`)
}
const clientLibText = existsSync(join(clientLib, 'index.js'))
  ? readFileSync(join(clientLib, 'index.js'), 'utf8')
  : ''
checkForbiddenText('packages/client/lib/index.js', clientLibText)
if (/dsh-tool-gateway\/contracts|\.\.\/gateway/u.test(clientLibText)) {
  fail(
    'client lib/index.js: must not import dsh-tool-gateway internals at runtime (duck-typed service only)',
  )
}
ok('client host bridge artifact scan')

// Cordis 插件入口四件套纪律：仅 name / inject / Config / apply，禁止 default 导出与测试便利导出
const ENTRY_EXPORTS = ['Config', 'apply', 'inject', 'name']
async function checkEntrySurfaces() {
  for (const name of ['gateway', 'client']) {
    const entry = join(root, 'packages', name, 'lib/index.js')
    if (!existsSync(entry)) continue
    try {
      const mod = await import(`${pathToFileURL(entry).href}?t=${Date.now()}`)
      const keys = Object.keys(mod).sort()
      if (JSON.stringify(keys) !== JSON.stringify(ENTRY_EXPORTS)) {
        fail(
          `${name}: entry exports must be exactly [${ENTRY_EXPORTS.join(',')}] (got [${keys.join(',')}])`,
        )
      }
      if (Object.hasOwn(mod, 'default')) fail(`${name}: entry must not export default`)
      if (typeof mod.apply !== 'function') fail(`${name}: entry apply must be a function`)
      if (typeof mod.name !== 'string' || !Array.isArray(mod.inject)) {
        fail(`${name}: entry name/inject shape invalid`)
      }
      if (typeof mod.Config !== 'function' && typeof mod.Config !== 'object') {
        fail(`${name}: entry Config schema missing`)
      }
      ok(`${name} entry surface`, keys.join(','))
    } catch (err) {
      fail(`${name}: entry import failed: ${err instanceof Error ? err.message : String(err)}`)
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
