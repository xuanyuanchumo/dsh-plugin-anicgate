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
      // AL-03：客户端排序必须使用 UTF-16 码元比较，禁用依赖 locale 的 localeCompare。
      if (/\blocaleCompare\b/.test(text)) violations.push(`${rel}: localeCompare breaks AL-03`)
    }
    expect(violations).toEqual([])
    // 宿主 main 插槽经 display:contents 把 .tg-root 暴露为 flex 主面板的直接 flex item：
    // width:auto + margin:auto 会按各标签内容固有宽度收缩，必须显式 width:100% + min-width:0。
    // 宿主 centerCol/frame 为固定视口高度且 overflow:hidden，.tg-root 必须自身成为纵向滚动容器。
    const ui = await fs.readFile(join(SRC_ROOT, 'client', 'panel-css.ts'), 'utf8')
    const rootRule = ui.match(/\.tg-root\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rootRule).toMatch(/\bwidth:\s*100%/)
    expect(rootRule).toMatch(/\bmin-width:\s*0/)
    expect(rootRule).toMatch(/\bheight:\s*100%/)
    expect(rootRule).toMatch(/\bmin-height:\s*0/)
    expect(rootRule).toMatch(/\bflex:\s*1 1 auto/)
    expect(rootRule).toMatch(/\boverflow-y:\s*auto/)
    expect(rootRule).toMatch(/\boverscroll-behavior:\s*contain/)
  })

  it('keeps long tables on shared pagination primitives and cross-tab shortcuts', async () => {
    const pool = await fs.readFile(join(SRC_ROOT, 'client', 'pages', 'Pool.ts'), 'utf8')
    const audit = await fs.readFile(join(SRC_ROOT, 'client', 'pages', 'Audit.ts'), 'utf8')
    const overview = await fs.readFile(join(SRC_ROOT, 'client', 'pages', 'Overview.ts'), 'utf8')
    const session = await fs.readFile(join(SRC_ROOT, 'client', 'pages', 'Session.ts'), 'utf8')
    const app = await fs.readFile(join(SRC_ROOT, 'client', 'app.ts'), 'utf8')
    expect(pool).toContain('Pagination')
    expect(pool).toContain('paginate(')
    expect(pool).not.toContain('loadMore')
    expect(pool).toContain('onOpenAudit')
    expect(pool).toContain('onPickSession')
    expect(audit).toContain('Pagination')
    expect(audit).toContain('/query?')
    expect(audit).toContain('/export?')
    expect(audit).toContain('data-audit-detail')
    expect(audit).toContain('initialTool')
    expect(overview).toContain('onNavigate')
    expect(session).toContain('onNavigate')
    expect(app).toContain('openAudit')
    expect(app).toContain('onPickSession')
    expect(app).toContain('auditSeed')
  })

  it('keeps panel CSS on official theme tokens and host-managed meta stylesheets', async () => {
    const ui = await fs.readFile(join(SRC_ROOT, 'client', 'panel-css.ts'), 'utf8')
    const marker = 'export const PANEL_CSS = `'
    const start = ui.indexOf(marker)
    expect(start, 'PANEL_CSS declaration').toBeGreaterThanOrEqual(0)
    const bodyStart = start + marker.length
    const end = ui.indexOf('`', bodyStart)
    expect(end, 'PANEL_CSS template literal').toBeGreaterThan(bodyStart)
    const css = ui.slice(bodyStart, end)
    // 旧版不存在的 --dsw-text/surface/border/color/radius-s|m 变量全部退役
    expect(css).not.toMatch(/--dsw-(?:text|surface|border|color)-/u)
    expect(css).not.toMatch(/--dsw-radius-[sm]\b/u)
    // 不写死十六进制色值；除 box-shadow 外不使用 rgb/rgba/hsl 颜色函数
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u)
    const withoutShadows = css.replace(/box-shadow\s*:[^;]+;/gu, '')
    expect(withoutShadows).not.toMatch(/\b(?:rgba?|hsla?|oklch|lab|lch)\s*\(/u)
    for (const token of [
      '--dsw-alias-label-primary',
      '--dsw-alias-card-fill',
      '--dsw-alias-border-l3',
      '--dsw-alias-bg-mask-1',
      '--dsw-alias-state-business-primary',
      '--dsw-elevation-panel',
      '--dsw-radius-panel',
      'corner-shape: round',
    ]) {
      expect(css, `token ${token}`).toContain(token)
    }
    // hover 一律包在 @media (hover: hover) 中（触屏不粘滞）
    expect(css).toMatch(/@media \(hover: hover\) \{/u)
    const outsideHover = css.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}/u, '')
    expect(outsideHover).not.toMatch(/:hover/u)
    // 胶囊配对 corner-shape；显式字号与行高配对；中性描边不出现 1px solid
    for (const rule of css.matchAll(/\{[^{}]*\}/gu)) {
      const body = rule[0]
      if (/border-radius:\s*999px/u.test(body)) expect(body).toMatch(/corner-shape:\s*round/u)
      if (/font-size:\s*/u.test(body)) expect(body).toMatch(/line-height:\s*/u)
    }
    expect(css).not.toMatch(/\b1px\s+solid\s+var\(--dsw-alias-border-/u)
    expect(css).toContain('.tg-pager')
    expect(css).toContain('.tg-pager-btn--current')
    expect(css).toContain('overflow-wrap: anywhere')
    expect(css).not.toContain('document.createElement')
    expect(ui).not.toContain('ensureStyles')
    expect(ui).not.toContain('STYLE_ID')

    const main = await fs.readFile(join(SRC_ROOT, 'client', 'main.ts'), 'utf8')
    expect(main).not.toContain('ensureStyles')
    expect(main).toContain('PANEL_CSS')
    const builder = await fs.readFile(join(process.cwd(), 'scripts', 'build-client.mjs'), 'utf8')
    expect(builder).toContain('meta: () =>')
    expect(builder).toContain('stylesheets:')
    expect(builder).toContain('PANEL_CSS')

    const pkg = JSON.parse(await fs.readFile(join(process.cwd(), 'package.json'), 'utf8')) as {
      exports?: Record<string, unknown>
      files?: string[]
      name?: string
    }
    expect(pkg.exports?.['./locale/*.json']).toBe('./locale/*.json')
    expect(pkg.exports?.['./icon']).toBe('./icon.svg')
    for (const file of ['locale/en.json', 'locale/zh.json', 'icon.svg']) {
      expect(pkg.files ?? []).toContain(file)
    }
    for (const locale of ['en', 'zh']) {
      const data = JSON.parse(
        await fs.readFile(join(process.cwd(), 'locale', `${locale}.json`), 'utf8'),
      ) as { meta?: { title?: string; description?: string } }
      expect(data.meta?.title?.trim(), `${locale} title`).toBeTruthy()
      expect(data.meta?.description?.trim(), `${locale} description`).toBeTruthy()
      expect(data.meta?.title).not.toBe(pkg.name)
    }
    const icon = await fs.readFile(join(process.cwd(), 'icon.svg'), 'utf8')
    expect(icon).toMatch(/^<svg[^>]*viewBox="0 0 36 36"/u)
    expect(icon.length).toBeLessThan(256 * 1024)
    expect(icon).not.toMatch(/<script|<style|<image|<foreignObject/iu)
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
        // v1.36：Config Schema 拆至 plugin-schema.ts（仍为单包插件唯一官方 schema 出口）
        if (rel === 'plugin-schema.ts' && m[1] === '@deepseek-ai/schemastery') continue
        violations.push(`${rel}: ${m[1]}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('keeps config persistence on official optional configEditor and honest UI fallback', async () => {
    const index =
      (await fs.readFile(join(SRC_ROOT, 'index.ts'), 'utf8')) +
      (await fs.readFile(join(SRC_ROOT, 'plugin-apply.ts'), 'utf8'))
    expect(index).toContain('createHostConfigPersistence')
    expect(index).toContain('persistence')
    const host = await fs.readFile(join(SRC_ROOT, 'host', 'config-editor.ts'), 'utf8')
    expect(host).toContain("get('configEditor', false)")
    expect(host).toContain('target.editor.edit')
    expect(host).toContain("reason: 'unavailable'")
    expect(host).toContain("reason: 'failed'")
    const routes = await fs.readFile(join(SRC_ROOT, 'bridge', 'route-table.ts'), 'utf8')
    expect(routes).toContain('persistence.persist')
    expect(routes).toContain('WORKSPACE_STORE_DIR_RESTART_REQUIRED')
    const config = await fs.readFile(join(SRC_ROOT, 'client', 'pages', 'Config.ts'), 'utf8')
    expect(config).toContain('env.persistence?.supported === false')
    expect(config).toContain('gateway.config.runtimeOnly')
    expect(config).toContain('gateway.config.persistFailedToast')
    // v1.31：词典拆分为 dict.ts + messages.zh.ts + messages.en.ts，聚合读取保持 zh+en 断言语义
    const dict =
      (await fs.readFile(join(SRC_ROOT, 'client', 'i18n', 'dict.ts'), 'utf8')) +
      (await fs.readFile(join(SRC_ROOT, 'client', 'i18n', 'messages.zh.ts'), 'utf8')) +
      (await fs.readFile(join(SRC_ROOT, 'client', 'i18n', 'messages.en.ts'), 'utf8'))
    for (const key of [
      'gateway.config.runtimeOnly',
      'gateway.config.runtimeOnlyToast',
      'gateway.config.persistFailedToast',
    ]) {
      const matches = dict.match(new RegExp(`'${key.replace('.', '\\.')}'`, 'g')) ?? []
      expect(matches.length, `${key} zh+en`).toBe(2)
    }
  })

  it('keeps shared/ modules free of external or cross-layer imports', async () => {
    const files = await walk(join(SRC_ROOT, 'shared'))
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const text = stripComments(await fs.readFile(file, 'utf8'))
      // 允许 shared/ 内部同层相对引用；禁止外部包或跨层依赖。
      expect(text, relative(SRC_ROOT, file)).not.toMatch(/\bimport\b[^;]*from\s+['"](?!\.\/)/)
    }
  })
})
