/**
 * 静态工程约束测试（v1.10，取代原规划中的 conventions 检查）：
 * - 浏览器侧不得引用 Node 内建模块或宿主私有包，不得使用 eval / new Function / dangerouslySetInnerHTML；
 * - 运行时代码不得静态导入 @deepseek-ai/* 包（只允许结构化宿主契约）；
 * - shared/ 单一事实来源目录保持零依赖纯常量。
 */
import { describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import { join, relative } from 'node:path'

const SRC_ROOT = join(process.cwd(), 'src')

async function walk(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await walk(full)))
    else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full)
  }
  return out
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

describe('engineering conventions (static)', () => {
  it('keeps browser code free of Node builtins and unsafe DOM sinks', async () => {
    const files = (await walk(join(SRC_ROOT, 'client'))).filter((f) => !f.endsWith('.d.ts'))
    expect(files.length).toBeGreaterThan(10)
    const violations: string[] = []
    for (const file of files) {
      const raw = await fs.readFile(file, 'utf8')
      const text = stripComments(raw)
      const rel = relative(SRC_ROOT, file)
      if (/from\s+['"]node:/.test(text) || /import\s*\(\s*['"]node:/.test(text))
        violations.push(`${rel}: node builtin import`)
      if (/from\s+['"]@deepseek-ai\//.test(text) || /require\(\s*['"]@deepseek-ai\//.test(text))
        violations.push(`${rel}: host private package import`)
      if (/\beval\s*\(|\bnew\s+Function\s*\(|dangerouslySetInnerHTML/.test(text))
        violations.push(`${rel}: dynamic code or unsafe HTML sink`)
    }
    expect(violations).toEqual([])
    // 宿主 main 插槽经 display:contents 把 .tg-root 暴露为 flex 主面板的直接 flex item：
    // width:auto + margin:auto 会按各标签内容固有宽度收缩，必须显式 width:100% + min-width:0。
    const ui = await fs.readFile(join(SRC_ROOT, 'client', 'ui.ts'), 'utf8')
    const rootRule = ui.match(/\.tg-root\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rootRule).toMatch(/\bwidth:\s*100%/)
    expect(rootRule).toMatch(/\bmin-width:\s*0/)
  })

  it('keeps runtime source free of undeclared host private package imports', async () => {
    const files = (await walk(SRC_ROOT)).filter((f) => !f.endsWith('.d.ts'))
    const violations: string[] = []
    for (const file of files) {
      const text = stripComments(await fs.readFile(file, 'utf8'))
      const rel = relative(SRC_ROOT, file).replace(/\\/g, '/')
      const re = /(?:^|\n)\s*import\s+(?!type\b)[^;\n]*from\s+['"](@deepseek-ai\/[^'"]+)['"]/g
      for (const m of text.matchAll(re)) {
        // 官方单包插件入口允许使用已声明 peer 的 schemastery 导出 Config Schema
        if (rel === 'index.ts' && m[1] === '@deepseek-ai/schemastery') continue
        violations.push(`${rel}: ${m[1]}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('keeps shared/ limits as a dependency-free constant module', async () => {
    const files = await walk(join(SRC_ROOT, 'shared'))
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const text = stripComments(await fs.readFile(file, 'utf8'))
      expect(text, relative(SRC_ROOT, file)).not.toMatch(/\bimport\b[^;]*from\s+['"]/)
    }
  })
})
