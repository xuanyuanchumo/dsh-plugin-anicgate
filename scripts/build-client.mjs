// scripts/build-client.mjs — 构建浏览器面板 IIFE bundle 并包装为宿主可加载的 client.js
// 用法：node scripts/build-client.mjs（由 packages/client 的 build 脚本调用）
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageDir = resolve(root, 'packages/client')
const bundlePath = resolve(root, '.tmp/client-bundle/dsh-tool-gateway-client.bundle.js')
const targetPath = resolve(packageDir, 'client.js')
const viteBin = resolve(root, 'node_modules/vite/bin/vite.js')
const vpBin = resolve(root, 'node_modules/vite-plus/bin/vp')

if (!existsSync(viteBin)) {
  console.error(`vite not found at ${viteBin}; run pnpm install first`)
  process.exit(1)
}

execFileSync(process.execPath, [viteBin, 'build', '--config', 'vite.client.config.mjs'], {
  cwd: packageDir,
  stdio: 'inherit',
})

if (!existsSync(bundlePath)) {
  console.error(`bundle not produced: ${bundlePath}`)
  process.exit(1)
}

const bundle = readFileSync(bundlePath, 'utf8').trim()
const output = `/* 由 packages/client/src/client 下的模块打包生成，请勿直接编辑。 */
(() => {
${bundle}

window.__ModuleLoader__.load({
  id: 'dsh-tool-gateway-client',
  factory(require) {
    const React = require('react')
    return __DSH_TOOL_GATEWAY_CLIENT__.createClient(React)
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
  execFileSync(process.execPath, [vpBin, 'fmt', 'client.js'], { cwd: packageDir, stdio: 'inherit' })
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
