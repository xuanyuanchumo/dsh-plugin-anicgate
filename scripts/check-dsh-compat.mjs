#!/usr/bin/env node
// scripts/check-dsh-compat.mjs — 宿主兼容矩阵守卫（规范见 网关端规范 10 §3，零外部依赖）
// 校验：engines.dsh 只含下限、测试/前向/远期宿主被接受、下限以下被拒绝、dsh-* peer 无上界、
//       清单 compat 声明为 open-ended、能力探测入口与回归测试存在、单包布局与 React 19 契约。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN_NAME = 'dsh-plugin-anicgate'
const FLOOR = '0.2.3-alpha.2'
const EXPECTED = `>=${FLOOR}`
// 已验证宿主：0.2.3-alpha.4 / 0.3.0-rc.1 / 0.3.0-rc.2（类型或转引实证）+ 0.3.0-rc.4（本机真机实测）
const TESTED = ['0.2.3-alpha.4', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.4']
const FORWARD = ['0.3.0', '0.3.1', '0.3.99']
const FUTURE = ['0.4.0', '0.5.0', '1.0.0', '99.0.0']
const REJECTED = ['0.1.0', '0.2.2', '0.2.3-alpha.1']
const failures = []

function parseSemver(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u.exec(v)
  if (!m) return null
  return {
    nums: [Number(m[1]), Number(m[2]), Number(m[3])],
    pre: m[4] ? m[4].split('.') : [],
  }
}

function cmpSemver(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a.nums[i] !== b.nums[i]) return a.nums[i] < b.nums[i] ? -1 : 1
  }
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return 1
  if (b.pre.length === 0) return -1
  const len = Math.max(a.pre.length, b.pre.length)
  for (let i = 0; i < len; i += 1) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/u.test(x)
    const ny = /^\d+$/u.test(y)
    if (nx && ny) {
      if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1
    } else if (nx !== ny) {
      return nx ? -1 : 1
    } else if (x !== y) {
      return x < y ? -1 : 1
    }
  }
  return 0
}

function satisfiesFloor(version, range) {
  const m = /^>=(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec(range)
  if (!m) return false
  const v = parseSemver(version)
  const floor = parseSemver(m[1])
  if (!v || !floor) return false
  return cmpSemver(v, floor) >= 0
}

// 与 node-semver 预发布匹配规则一致：预发布版本只在同一 [major,minor,patch] 元组、
// 且该比较子自身带预发布标签时才满足；稳定版满足任何下界。
function satisfiesComparator(version, clause) {
  const m = /^>=(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec(clause)
  if (!m) return false
  const v = parseSemver(version)
  const base = parseSemver(m[1])
  if (!v || !base) return false
  if (cmpSemver(v, base) < 0) return false
  if (v.pre.length === 0) return true
  if (base.pre.length === 0) return false
  return v.nums[0] === base.nums[0] && v.nums[1] === base.nums[1] && v.nums[2] === base.nums[2]
}

function satisfiesPeer(version, range) {
  if (typeof range !== 'string' || range.includes('<')) return false
  return range
    .split('||')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((clause) => satisfiesComparator(version, clause))
}

if (existsSync(join(root, 'packages'))) {
  failures.push('single-package rule: packages/ directory must not exist')
}
if (existsSync(join(root, 'pnpm-workspace.yaml'))) {
  failures.push('single-package rule: pnpm-workspace.yaml must not exist')
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const name = PLUGIN_NAME
if (pkg.name !== PLUGIN_NAME) failures.push(`package.json name ${pkg.name} != ${PLUGIN_NAME}`)
if (pkg.private === true) failures.push('package.json must not be private')

const engine = pkg.engines?.dsh
if (engine !== EXPECTED) {
  failures.push(`${name}: engines.dsh=${String(engine)} != ${EXPECTED}`)
} else {
  for (const v of [...TESTED, ...FORWARD, ...FUTURE]) {
    if (!satisfiesFloor(v, engine))
      failures.push(`${name}: engines.dsh rejects announced host ${v}`)
  }
  for (const v of REJECTED) {
    if (satisfiesFloor(v, engine)) failures.push(`${name}: engines.dsh unexpectedly accepts ${v}`)
  }
  if (engine.includes('<') || engine.includes('||') || engine.includes(' ')) {
    failures.push(`${name}: engines.dsh caps the host ceiling or uses non-floor syntax (${engine})`)
  }
}

for (const [peer, range] of Object.entries(pkg.peerDependencies ?? {})) {
  if (!Object.hasOwn(pkg.devDependencies ?? {}, peer)) {
    failures.push(`peer ${peer} must also be declared in devDependencies`)
  }
  if (!peer.startsWith('@deepseek-ai/')) continue
  if (typeof range !== 'string' || range.includes('<')) {
    failures.push(`peer ${peer}@${String(range)} caps the host compatibility ceiling`)
    continue
  }
  if (peer.startsWith('@deepseek-ai/dsh-')) {
    for (const v of [...TESTED, ...FORWARD, ...FUTURE]) {
      if (!satisfiesPeer(v, range))
        failures.push(`peer ${peer}@${range} rejects announced host ${v}`)
    }
  }
}

// React 19 客户端运行时（官方 0.2.3-alpha.2 起不再支持 React 18）
if (
  typeof pkg.peerDependencies?.react !== 'string' ||
  !pkg.peerDependencies.react.startsWith('^19.3.1')
) {
  failures.push(
    `peer react must be ^19.3.1 (React 19 runtime), got ${String(pkg.peerDependencies?.react)}`,
  )
}
if (pkg.dsh?.client?.platform !== 'web')
  failures.push('package.json dsh.client.platform must be web')
if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml')
  failures.push('package.json dsh.bundle.patch must be ./cordis.patch.yml')
if (!pkg.exports?.['./client']) failures.push('package.json exports["./client"] is required')
if (!pkg.exports?.['./types']) failures.push('package.json exports["./types"] is required')
if (pkg.exports?.['./locale/*.json'] !== './locale/*.json')
  failures.push('package.json exports["./locale/*.json"] is required for display metadata')
if (pkg.exports?.['./icon'] !== './icon.svg')
  failures.push('package.json exports["./icon"] is required for display metadata')

const manifestPath = join(root, 'dsh-plugin.json')
if (!existsSync(manifestPath)) {
  failures.push('dsh-plugin.json is missing')
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (manifest.manifestVersion !== '0.15') {
    failures.push('dsh-plugin.json manifestVersion must be "0.15"')
  }
  if (manifest.id !== PLUGIN_NAME || manifest.name !== PLUGIN_NAME) {
    failures.push(`dsh-plugin.json id/name must both be ${PLUGIN_NAME}`)
  }
  const compat = manifest['x-host-compat']
  if (compat?.policy !== 'open-ended') {
    failures.push('dsh-plugin.json x-host-compat.policy must be open-ended')
  }
  const hosts = Array.isArray(manifest.compat?.hosts) ? manifest.compat.hosts : []
  if (hosts.length === 0 || hosts.some((h) => typeof h !== 'string' || h.includes('<'))) {
    failures.push('compat.hosts must be an open list of lower bounds without ceiling')
  }
  for (const v of TESTED) {
    const covered = hosts.some((h) => satisfiesFloor(v, h))
    if (!covered) failures.push(`compat.hosts does not cover verified host ${v}`)
  }
  if (!Array.isArray(compat?.verified) || compat.verified.length === 0) {
    failures.push('x-host-compat.verified must list evidence-backed host versions')
  }
  for (const v of compat?.verified ?? []) {
    if (!satisfiesFloor(v, engine ?? EXPECTED)) {
      failures.push(`verified host ${v} does not satisfy engines.dsh`)
    }
  }
  const componentEntry = manifest.contributes?.['x-components']?.[0]?.entry
  if (componentEntry !== PLUGIN_NAME) {
    failures.push(`x-components[0].entry must equal package name ${PLUGIN_NAME}`)
  }
  if (manifest.facets?.host?.entry !== 'lib/index.js')
    failures.push('manifest facets.host.entry must be lib/index.js')
  if (manifest.facets?.client?.entry !== 'client.js')
    failures.push('manifest facets.client.entry must be client.js')
}

const adapterPath = join(root, 'src/host/adapter.ts')
const adapter = existsSync(adapterPath) ? readFileSync(adapterPath, 'utf8') : ''
if (!/export function detectCapabilities/u.test(adapter)) {
  failures.push('src/host/adapter.ts must export detectCapabilities')
}
for (const probe of ['getAll', 'guard', 'restrict', 'webServer', 'workingDirectory']) {
  if (!adapter.includes(probe)) failures.push(`detectCapabilities is missing probe for ${probe}`)
}
const capabilityTests = ['units', 'core']
  .map((n) => join(root, `test/${n}.test.ts`))
  .filter((f) => existsSync(f) && readFileSync(f, 'utf8').includes('detectCapabilities'))
if (capabilityTests.length === 0) {
  failures.push('no regression test references detectCapabilities')
}

if (failures.length > 0) {
  console.error('compat:check FAILED')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(
  `compat:check passed (single-package ${PLUGIN_NAME}, floor=${EXPECTED}, tested=${TESTED.join(', ')})`,
)
