#!/usr/bin/env node
// scripts/check-release.mjs — 单包发布闭包校验（规范见 网关端规范 16 §3.2，零外部依赖）
// 校验：版本一致 / files 与 manifest 路径 / 产物扫描 / 兼容性守卫 / CHANGELOG / 运行时数据隔离 /
//       单包布局 / 生成并复算 SHA256SUMS（可复现）。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN_NAME = 'dsh-plugin-anicgate'
const failures = []
const toPosix = (p) => p.split(sep).join('/')
const RUNTIME_DATA =
  /^(workspaces.*\.json|workspace-usage.*\.json|gateway-state.*\.json|.*\.lock|.*\.corrupt\..*)$/u

function loadJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

const rootPkg = loadJson(join(root, 'package.json'))
const version = rootPkg.version
const [major, minor] = version.split('.')

if (existsSync(join(root, 'packages')))
  failures.push('single-package rule: packages/ must not exist')
if (existsSync(join(root, 'pnpm-workspace.yaml')))
  failures.push('single-package rule: pnpm-workspace.yaml must not exist')
if (rootPkg.name !== PLUGIN_NAME) failures.push(`package.json name must be ${PLUGIN_NAME}`)
if (rootPkg.private === true) failures.push('package.json must not be private')

// 1. 版本一致
const docManifestPath = join(root, 'docs/doc-manifest.json')
if (existsSync(docManifestPath)) {
  const dm = loadJson(docManifestPath)
  if (dm.setVersion !== `${major}.${minor}`) {
    failures.push(`docs/doc-manifest.json setVersion=${dm.setVersion} != ${major}.${minor}`)
  }
  for (const doc of dm.docs ?? []) {
    if (doc.version !== dm.setVersion) {
      failures.push(
        `docs/doc-manifest.json: ${doc.path} version=${doc.version} != setVersion ${dm.setVersion}`,
      )
    }
    if (doc.updated && !/^\d{4}-\d{2}-\d{2}$/u.test(doc.updated)) {
      failures.push(`docs/doc-manifest.json: ${doc.path} invalid updated ${doc.updated}`)
    }
  }
}

// 2/7. 单包 files 白名单、引用路径、运行时数据隔离
const manifest = loadJson(join(root, 'dsh-plugin.json'))
if (manifest.version !== version)
  failures.push(`dsh-plugin.json version ${manifest.version} != ${version}`)
if (manifest.manifestVersion !== '0.15')
  failures.push('dsh-plugin.json manifestVersion must be "0.15"')
if (manifest['x-host-compat']?.policy !== 'open-ended') {
  failures.push('dsh-plugin.json x-host-compat.policy must be open-ended')
}
if (manifest.id !== rootPkg.name || manifest.name !== rootPkg.name)
  failures.push('manifest id/name mismatch')
for (const [facetName, facet] of Object.entries(manifest.facets ?? {})) {
  if (typeof facet?.entry === 'string' && !existsSync(join(root, facet.entry))) {
    failures.push(`manifest facets.${facetName}.entry missing ${facet.entry}`)
  }
}
const patchText = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
const patchIds = [...patchText.matchAll(/^\s*-\s+id:\s*([^\s#]+)/gmu)].map((m) => m[1])
if (patchIds.length !== 1 || patchIds[0] !== PLUGIN_NAME) {
  failures.push(`cordis.patch.yml must contain exactly one row id=${PLUGIN_NAME}`)
}

const closure = []
for (const entry of rootPkg.files ?? []) {
  const full = join(root, entry)
  if (!existsSync(full)) {
    failures.push(`files entry missing ${entry}`)
    continue
  }
  if (RUNTIME_DATA.test(entry)) failures.push(`files includes runtime data ${entry}`)
  const st = statSync(full)
  if (st.isDirectory()) {
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const f = join(d, e.name)
        if (e.isDirectory()) {
          if (e.name === 'client-bundle') {
            failures.push(`lib/client-bundle leaked into closure`)
            continue
          }
          walk(f)
        } else {
          if (RUNTIME_DATA.test(e.name)) failures.push(`runtime data in lib: ${e.name}`)
          if (e.name.endsWith('.map')) failures.push(`source map in lib: ${e.name}`)
          closure.push(toPosix(relative(root, f)))
        }
      }
    }
    walk(full)
  } else if (st.isFile()) {
    if (entry.endsWith('.map')) failures.push(`source map in closure: ${entry}`)
    closure.push(toPosix(relative(root, full)))
  }
}
for (const required of [
  'lib/index.js',
  'lib/contracts.js',
  'lib/index.d.ts',
  'lib/contracts.d.ts',
  'client.js',
  'dsh-plugin.json',
  'cordis.patch.yml',
  'README.md',
  'CHANGELOG.md',
  'locale/en.json',
  'locale/zh.json',
  'icon.svg',
]) {
  if (!closure.includes(required)) failures.push(`${required} missing from release closure`)
}

// 产物危险模式扫描（覆盖全部发布的 .js）
for (const rel of closure.filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(join(root, rel), 'utf8')
  if (/\beval\s*\(|\bnew\s+Function\b|dangerouslySetInnerHTML|document\.write\s*\(/u.test(text)) {
    failures.push(`${rel}: forbidden dynamic-code pattern`)
  }
  if (text.includes('sourceMappingURL=')) failures.push(`${rel}: sourceMappingURL leaked`)
}

// client.js 专项
const clientBuf = existsSync(join(root, 'client.js'))
  ? readFileSync(join(root, 'client.js'))
  : Buffer.alloc(0)
if (clientBuf.length > 320 * 1024)
  failures.push(`client.js exceeds 320 KB (${(clientBuf.length / 1024).toFixed(1)} KB)`)
const clientText = clientBuf.toString('utf8')
if (clientText.includes('@deepseek-ai/'))
  failures.push('client.js references @deepseek-ai/ runtime package')
if (!new RegExp(`id:\\s*['"]${PLUGIN_NAME}['"]`, 'u').test(clientText))
  failures.push('client.js loader id must equal package name')
if (/dsh-tool-gateway-client/u.test(clientText))
  failures.push('client.js still references legacy dsh-tool-gateway-client')

// 4. 兼容性守卫
try {
  execFileSync(process.execPath, [join(root, 'scripts/check-dsh-compat.mjs')], {
    cwd: root,
    stdio: 'pipe',
  })
} catch (err) {
  const detail =
    err instanceof Error && 'stdout' in err ? String(err.stdout) + String(err.stderr) : String(err)
  failures.push(`check-dsh-compat.mjs failed:\n${detail.trim()}`)
}

// 6. CHANGELOG 顶部段落
const changelogPath = join(root, 'CHANGELOG.md')
if (!existsSync(changelogPath)) {
  failures.push('CHANGELOG.md is missing')
} else {
  const changelog = readFileSync(changelogPath, 'utf8')
  const firstHeading = changelog.split(/\r?\n/u).find((line) => /^##\s+/u.test(line)) ?? ''
  if (!firstHeading.includes(version))
    failures.push(`CHANGELOG.md top heading "${firstHeading}" does not mention ${version}`)
  const topSection = changelog.split(/\r?\n##\s+/u)[1] ?? changelog.slice(0, 1500)
  for (const word of ['Added', 'Changed', 'Fixed', 'Security']) {
    if (!topSection.includes(`### ${word}`))
      failures.push(`CHANGELOG.md ${version} section missing "### ${word}"`)
  }
}

// 5. SHA256SUMS（可复现）
const sorted = [...new Set(closure)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
const lines = sorted.map((rel) => {
  const hash = createHash('sha256')
    .update(readFileSync(join(root, rel)))
    .digest('hex')
  return `${hash}  ${rel}`
})
const sumsPath = join(root, 'SHA256SUMS')
const sumsContent = `${lines.join('\n')}\n`
writeFileSync(sumsPath, sumsContent, 'utf8')
// 复算一次，确保稳定
const recomputed = sorted
  .map(
    (rel) =>
      `${createHash('sha256')
        .update(readFileSync(join(root, rel)))
        .digest('hex')}  ${rel}`,
  )
  .join('\n')
if (`${recomputed}\n` !== sumsContent) failures.push('SHA256SUMS is not reproducible')

if (failures.length > 0) {
  console.error('release:check FAILED')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log(
  `release:check passed (single-package v${version}, ${sorted.length} closure files, SHA256SUMS updated)`,
)
for (const line of lines) console.log(`  ${line}`)
