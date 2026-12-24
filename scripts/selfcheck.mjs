#!/usr/bin/env node
// scripts/selfcheck.mjs — 包面/发布元数据自检（零外部依赖，v1.16）
// 校验：版本单一事实来源、包面必需文件、manifest 与包名、locale/icon、README/LICENSE/NOTICE、
//       CI/发布工作流存在与关键安全约束、开放宿主上界声明。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const checks = []
const ok = (name) => checks.push(name)
const fail = (msg) => failures.push(msg)
const read = (rel) => readFileSync(join(root, rel), 'utf8')
const exists = (rel) => existsSync(join(root, rel))

function needFile(rel) {
  if (!exists(rel)) fail(`missing required file: ${rel}`)
  else ok(`file ${rel}`)
}

for (const f of [
  'package.json',
  'dsh-plugin.json',
  'cordis.patch.yml',
  'README.md',
  'README.en.md',
  'LICENSE',
  'NOTICE',
  'CHANGELOG.md',
  'icon.svg',
  'locale/zh.json',
  'locale/en.json',
  'client.js',
  'lib/index.js',
  'lib/index.d.ts',
  'lib/contracts.js',
  'lib/contracts.d.ts',
  'SHA256SUMS',
  '.gitattributes',
  '.npmrc',
  '.github/workflows/ci.yml',
  '.github/workflows/release.yml',
  '.github/workflows/publish.yml',
]) {
  needFile(f)
}

const pkg = JSON.parse(read('package.json'))
const manifest = JSON.parse(read('dsh-plugin.json'))
const version = pkg.version

if (manifest.version !== version)
  fail(`dsh-plugin.json version ${manifest.version} != package.json ${version}`)
if (pkg.name !== 'dsh-plugin-anicgate' || manifest.id !== pkg.name || manifest.name !== pkg.name)
  fail('package/manifest name mismatch')
if (!/^\d+\.\d+\.\d+$/u.test(version)) fail(`package version must be x.y.z: ${version}`)
if (pkg.private === true) fail('package.json must not be private')

const changeTop = read('CHANGELOG.md')
  .split(/\r?\n/u)
  .find((l) => /^##\s+/u.test(l))
if (!changeTop?.includes(version))
  fail(`CHANGELOG top heading does not mention ${version}: ${changeTop ?? '(none)'}`)

const contracts = read('src/contracts/diagnostics.ts')
const core = read('src/gateway/core.ts')
const verifyReal = read('scripts/verify-real.mjs')
for (const [label, text, re] of [
  ['src/contracts/diagnostics.ts API_VERSION', contracts, /export const API_VERSION = '([^']+)'/u],
  ['src/gateway/core.ts VERSION', core, /const VERSION = '([^']+)'/u],
  ['scripts/verify-real.mjs EXPECTED_VERSION', verifyReal, /EXPECTED_VERSION = '([^']+)'/u],
]) {
  const m = re.exec(text)
  if (!m || m[1] !== version) fail(`${label} mismatch: ${m?.[1] ?? 'missing'} != ${version}`)
}

if (pkg.engines?.dsh !== '>=0.2.3-alpha.2') fail(`engines.dsh changed: ${pkg.engines?.dsh}`)
if (/<=|<[^=]/u.test(pkg.engines?.dsh ?? '')) fail('engines.dsh must not set an upper bound')
if (manifest['x-host-compat']?.policy !== 'open-ended')
  fail('x-host-compat.policy must stay open-ended')
if (manifest.manifestVersion !== '0.15') fail('manifestVersion must be 0.15')

for (const f of ['README.md', 'README.en.md', 'LICENSE', 'NOTICE']) {
  if ((pkg.files ?? []).includes(f) === false) fail(`package files whitelist missing ${f}`)
}
if (!/MIT License/u.test(read('LICENSE'))) fail('LICENSE is not MIT')
if (!/MIT/u.test(pkg.license ?? '')) fail('package license should be MIT')
if (!/# dsh-plugin-anicgate/u.test(read('README.md'))) fail('README.md title missing')
if (!/## Related Plugins/u.test(read('README.en.md')))
  fail('README.en.md missing Related Plugins section')
if (!/AI Generation Notice/u.test(read('README.en.md')))
  fail('README.en.md missing AI Generation Notice section')

for (const file of ['locale/zh.json', 'locale/en.json']) {
  try {
    const data = JSON.parse(read(file))
    if (!data?.meta?.title || !data?.meta?.description)
      fail(`${file}: meta.title/description missing`)
  } catch (err) {
    fail(`${file}: invalid JSON (${err instanceof Error ? err.message : String(err)})`)
  }
}
const svg = read('icon.svg')
if (!/<svg[\s>]/u.test(svg) || /<script/iu.test(svg))
  fail('icon.svg must be self-contained safe SVG')

for (const wf of ['ci.yml', 'release.yml', 'publish.yml']) {
  const text = read(`.github/workflows/${wf}`)
  if (/\buses:\s*[^@\s]+\s*$/mu.test(text.replace(/#.*$/gmu, '')))
    fail(`${wf}: actions must be pinned to a commit SHA`)
  if (!/permissions:/u.test(text)) fail(`${wf}: missing least-privilege permissions block`)
  if (!/concurrency:/u.test(text)) fail(`${wf}: missing concurrency block`)
  if (!/timeout-minutes:/u.test(text)) fail(`${wf}: missing timeout-minutes`)
}
const ci = read('.github/workflows/ci.yml')
const rel = read('.github/workflows/release.yml')
if (!/pnpm install --frozen-lockfile/u.test(ci)) fail('ci.yml must install frozen lockfile')
if (!/pnpm run gate/u.test(ci)) fail('ci.yml must run pnpm run gate')
if (!/check-release\.mjs|pnpm run gate/u.test(rel)) fail('release.yml must run release gates')

if (failures.length > 0) {
  console.error('selfcheck FAILED')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(`selfcheck passed (${checks.length} file checks, v${version}, package surface ready)`)
