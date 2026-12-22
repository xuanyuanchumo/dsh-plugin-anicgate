/**
 * v1.20：宿主工具名与插件声明的统一命名契约（单一事实来源）。
 * - 宿主真实工具名允许 camelCase（例如 `analyzeImage`），旧版仅小写正则会静默丢弃这类工具；
 * - 首字符必须为小写 ASCII 字母（宿主/插件命名惯例），后续允许大小写字母/数字/下划线/点/连字符（支持 `analyzeImage`），
 *   长度 1..64，避免原型污染键与空白歧义；
 * - 展示与检索时大小写保持原样（host registry 区分大小写），仅在匹配时做大小写无关处理。
 */
export const TOOL_NAME_RE = /^[a-z][A-Za-z0-9_.-]{0,63}$/

export function isValidToolName(value: unknown): value is string {
  return typeof value === 'string' && TOOL_NAME_RE.test(value)
}

/**
 * 把工具名拆为小写检索词：支持 camelCase、snake_case、kebab-case、点分命名空间。
 * 例：`analyzeImage` → ['analyze', 'image']；`vault_list` → ['vault', 'list']。
 */
export function toolNameTokens(name: string): string[] {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of spaced.split(/[^A-Za-z0-9]+/)) {
    const tok = raw.toLowerCase()
    if (tok.length < 2 || tok.length > 32 || seen.has(tok)) continue
    seen.add(tok)
    out.push(tok)
  }
  return out
}
