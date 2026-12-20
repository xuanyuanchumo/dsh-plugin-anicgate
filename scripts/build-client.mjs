// scripts/build-client.mjs — 构建浏览器面板 IIFE bundle 并包装为单包根目录的 client.js
// 用法：node scripts/build-client.mjs（由根 package.json 的 build 脚本调用）
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bundlePath = resolve(root, '.tmp/client-bundle/dsh-plugin-anicgate.bundle.js')
const targetPath = resolve(root, 'client.js')
const vpBin = resolve(root, 'node_modules/vite-plus/bin/vp')

if (!existsSync(vpBin)) {
  console.error(`vite-plus not found at ${vpBin}; run pnpm install first`)
  process.exit(1)
}

execFileSync(process.execPath, [vpBin, 'build', '--config', 'vite.client.config.mjs'], {
  cwd: root,
  stdio: 'inherit',
})

if (!existsSync(bundlePath)) {
  console.error(`bundle not produced: ${bundlePath}`)
  process.exit(1)
}

const bundle = readFileSync(bundlePath, 'utf8').trim()
const output = `/* 由 src/client 下的模块打包生成，请勿直接编辑。 */
(() => {
${bundle}

window.__ModuleLoader__.load({
  id: 'dsh-plugin-anicgate',
  factory(require) {
    const React = require('react')
    return __DSH_PLUGIN_ANICGATE__.createClient(React)
  },
})
})()
`

// 自检（先于格式化）：不得出现宿主包运行时 import、JSX runtime 或双份 React
if (
  /from\s+['"]@deepseek-ai\//u.test(output) ||
  /react\/jsx-runtime/u.test(output) ||
  /require\(['"]react['"]\)/u.test(bundle)
) {
  console.error('client bundle leaks host/react runtime imports')
  process.exit(1)
}

writeFileSync(targetPath, output, 'utf8')
try {
  execFileSync(process.execPath, [vpBin, 'fmt', 'client.js'], { cwd: root, stdio: 'inherit' })
} catch (err) {
  console.warn(`vp fmt skipped: ${err instanceof Error ? err.message : String(err)}`)
}

const written = readFileSync(targetPath, 'utf8')
const kb = (Buffer.byteLength(written, 'utf8') / 1024).toFixed(1)
console.log(`client bundle written: ${targetPath} (${kb} KB)`)
if (Buffer.byteLength(written, 'utf8') > 320 * 1024) {
  console.error(`client.js exceeds 320 KB budget (${kb} KB)`)
  process.exit(1)
}
