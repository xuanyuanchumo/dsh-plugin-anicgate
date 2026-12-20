#!/usr/bin/env node
// docs/check-docs.mjs — 文档集零依赖校验脚本（规范见网关端规范 13 §3.3）
// 用法：node docs/check-docs.mjs
// 退出码：0 = 全部通过；1 = 存在违规（逐条打印违规清单）
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { dirname, join, relative, sep, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DOCS_ROOT = dirname(fileURLToPath(import.meta.url))
const MANIFEST_PATH = join(DOCS_ROOT, 'doc-manifest.json')
const ALLOWED_SERIES = new Set(['root', 'plugin', 'gateway'])
const ALLOWED_STATUS = new Set(['current', 'superseded', 'draft', 'deprecated'])
const SKIP_DIRS = new Set(['node_modules', '.git', '.vitepress'])

/** @type {string[]} */
const violations = []
/** @type {string[]} */
const warnings = []

const fail = (file, msg) => violations.push(`${file}: ${msg}`)
const warn = (file, msg) => warnings.push(`${file}: ${msg}`)
const toPosix = (p) => p.split(sep).join('/')

function walkMarkdown(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walkMarkdown(join(dir, entry.name), out)
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push(toPosix(relative(DOCS_ROOT, join(dir, entry.name))))
    }
  }
  return out
}

/** 返回去掉围栏代码块后的 [行号, 行文本] 列表；同时返回全部标题 slug */
function scanLines(text) {
  const lines = text.split(/\r?\n/)
  const visible = []
  const slugs = new Set()
  let inFence = false
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence
      return
    }
    if (inFence) return
    visible.push([i + 1, line])
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (m) slugs.add(slugify(m[2]))
  })
  return { visible, slugs }
}

function slugify(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
}

function checkManifest() {
  if (!existsSync(MANIFEST_PATH)) {
    fail('doc-manifest.json', '清单文件不存在')
    return null
  }
  let manifest
  try {
    manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
  } catch (err) {
    fail('doc-manifest.json', `JSON 解析失败：${err.message}`)
    return null
  }
  const docs = Array.isArray(manifest.docs) ? manifest.docs : []
  if (docs.length === 0) fail('doc-manifest.json', 'docs 为空')
  const seenIds = new Set()
  const seenPaths = new Set()
  for (const d of docs) {
    const tag = d.id || '(missing id)'
    for (const key of [
      'id',
      'path',
      'title',
      'series',
      'version',
      'status',
      'owner',
      'updated',
      'dependsOn',
    ]) {
      if (d[key] === undefined || d[key] === null || d[key] === '') fail(tag, `缺少字段 ${key}`)
    }
    if (seenIds.has(d.id)) fail(tag, 'id 重复')
    seenIds.add(d.id)
    if (seenPaths.has(d.path)) fail(tag, `path 重复：${d.path}`)
    seenPaths.add(d.path)
    if (!ALLOWED_SERIES.has(d.series)) fail(tag, `series 非法：${d.series}`)
    if (!ALLOWED_STATUS.has(d.status)) fail(tag, `status 非法：${d.status}`)
    if (!/^\d+\.\d+(\.\d+)?$/.test(String(d.version)))
      fail(tag, `version 非 vX.Y 形式：${d.version}`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.updated)))
      fail(tag, `updated 非 YYYY-MM-DD：${d.updated}`)
    if (!Array.isArray(d.dependsOn)) fail(tag, 'dependsOn 必须为数组')
  }
  for (const d of docs) {
    for (const dep of d.dependsOn || []) {
      if (!seenIds.has(dep)) fail(d.id, `dependsOn 引用了不存在的 id：${dep}`)
    }
    if (Array.isArray(d.dependsOn) && d.dependsOn.includes(d.id))
      fail(d.id, 'dependsOn 不得引用自身')
  }
  return docs
}

function checkFile(doc) {
  const abs = join(DOCS_ROOT, ...doc.path.split('/'))
  const rel = doc.path
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    fail(rel, '清单中的文件不存在')
    return
  }
  const text = readFileSync(abs, 'utf8')
  const rawLines = text.split(/\r?\n/)

  // 1) H1 与 title 一致
  const h1 = rawLines.find((l) => /^#\s+/.test(l))
  if (!h1) fail(rel, '缺少一级标题（H1）')
  else {
    const h1Text = h1.replace(/^#\s+/, '').trim()
    if (h1Text !== doc.title)
      fail(rel, `H1 与清单 title 不一致：\n    H1    = ${h1Text}\n    title = ${doc.title}`)
  }

  // 2) 状态行与版本号
  const statusLine = rawLines.slice(0, 8).find((l) => /^>\s*状态：/.test(l))
  let statusVersion = null
  if (!statusLine) fail(rel, '前 8 行内缺少 "> 状态：vX.Y" 状态行')
  else {
    const m = /^>\s*状态：\s*v(\d+(?:\.\d+)*)/.exec(statusLine)
    if (!m) fail(rel, `状态行格式不符（应形如 "> 状态：v1.2 基线"）：${statusLine.slice(0, 60)}`)
    else statusVersion = m[1]
    if (statusVersion && statusVersion !== String(doc.version)) {
      fail(rel, `状态行版本 v${statusVersion} 与清单 version ${doc.version} 不一致`)
    }
  }

  // 3) 变更记录一节且包含当前版本
  const changelogIdx = rawLines.findIndex((l) => /^##\s+.*变更记录/.test(l))
  if (changelogIdx < 0) fail(rel, '缺少“变更记录”一节（## … 变更记录）')
  else {
    const tail = rawLines.slice(changelogIdx).join('\n')
    const esc = String(doc.version).replace(/\./g, '\\.')
    const re = new RegExp(`^\\|\\s*v${esc}\\s*\\|`, 'm')
    if (!re.test(tail)) fail(rel, `变更记录表中缺少当前版本行：| v${doc.version} |`)
  }

  // 4) 链接校验（跳过围栏代码块）
  const { visible, slugs } = scanLines(text)
  const linkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
  for (const [lineNo, line] of visible) {
    const withoutInline = line.replace(/`[^`]*`/g, '')
    let m
    linkRe.lastIndex = 0
    while ((m = linkRe.exec(withoutInline)) !== null) {
      const target = m[1].trim()
      if (/^(https?:|mailto:|tel:|data:)/i.test(target)) continue
      if (target.startsWith('#')) {
        const frag = decodeURIComponent(target.slice(1)).toLowerCase()
        if (frag && !slugs.has(frag)) {
          fail(rel, `第 ${lineNo} 行同文件锚点无匹配标题：#${frag}`)
        }
        continue
      }
      const [pathPart, fragPart] = target.split('#')
      const decoded = decodeURIComponent(pathPart)
      const targetAbs = resolve(dirname(abs), decoded)
      if (!existsSync(targetAbs)) {
        fail(rel, `第 ${lineNo} 行链接目标不存在：${target}`)
        continue
      }
      // 跨文件锚点不做全量校验（13 §3.3 约定）
      if (fragPart) warn(rel, `第 ${lineNo} 行跨文件锚点未校验：${target}`)
    }
  }

  // 5) 禁用词（README/13 等描述规则本身的行以“禁用词”字样豁免）
  const banned = [
    { name: 'TODO', re: /\bTODO\b/ },
    { name: 'TBD', re: /\bTBD\b/ },
    { name: '待补', re: /待补/ },
    { name: 'handoff', re: /\bhandoff\b/i },
    { name: '/tmp/', re: /\/tmp\// },
  ]
  const winPath = /(^|[^A-Za-z])[A-Za-z]:\\/
  for (const [lineNo, line] of visible) {
    if (line.includes('禁用词')) continue
    const stripped = line.replace(/`[^`]*`/g, '')
    for (const b of banned) {
      if (b.re.test(stripped)) fail(rel, `第 ${lineNo} 行出现禁用词 ${b.name}`)
    }
    if (winPath.test(stripped) && !stripped.includes('同类工程')) {
      fail(rel, `第 ${lineNo} 行出现绝对 Windows 路径（同类工程引用请标注“同类工程”）`)
    }
  }
}

const docs = checkManifest()
const diskFiles = walkMarkdown(DOCS_ROOT)
if (docs) {
  const manifestPaths = new Set(docs.map((d) => d.path))
  for (const f of diskFiles) {
    if (!manifestPaths.has(f)) fail(f, '孤立文档：存在于 docs/ 但不在 doc-manifest.json 中')
  }
  for (const doc of docs) checkFile(doc)
}

const mode = process.argv.includes('--json')
if (mode) {
  console.log(
    JSON.stringify(
      { ok: violations.length === 0, violations, warnings, checked: docs ? docs.length : 0 },
      null,
      2,
    ),
  )
} else {
  for (const w of warnings) console.log(`  [warn] ${w}`)
  if (violations.length === 0) {
    console.log(
      `check-docs: OK — ${docs ? docs.length : 0} 篇文档、${diskFiles.length} 个 md 文件全部通过（warnings: ${warnings.length}）`,
    )
  } else {
    console.error(`check-docs: FAILED — ${violations.length} 项违规`)
    for (const v of violations) console.error(`  - ${v}`)
  }
}
process.exit(violations.length === 0 ? 0 : 1)
