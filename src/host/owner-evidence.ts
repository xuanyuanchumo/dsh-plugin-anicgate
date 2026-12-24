/**
 * v1.31：工具归属证据匹配纯函数域（从 host/plugin-owners.ts 拆分）。
 * 负责标识符边界匹配、工具名/包名 token 归一、注册式命名与定义字面量证据、标签/反引号证据与包名前缀打分；
 * 全部为无状态纯函数，不读取宿主服务；归属候选与合并逻辑仍位于 plugin-owners.ts。
 */

const REGISTRATION_VERBS = [
  'apply',
  'register',
  'create',
  'install',
  'setup',
  'make',
  'add',
  'mount',
  'ensure',
] as const

export function isIdentChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  )
}

/** 在文本中查找精确标识符边界匹配（避免 `read` 命中 `thread`）。 */
export function containsIdentifier(text: string, needle: string): boolean {
  if (!text || !needle) return false
  let from = 0
  for (;;) {
    const idx = text.indexOf(needle, from)
    if (idx < 0) return false
    const before = idx > 0 ? text.charCodeAt(idx - 1) : -1
    const afterIdx = idx + needle.length
    const after = afterIdx < text.length ? text.charCodeAt(afterIdx) : -1
    if ((before < 0 || !isIdentChar(before)) && (after < 0 || !isIdentChar(after))) return true
    from = idx + 1
  }
}

export function splitTokens(value: string): string[] {
  const out: string[] = []
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
  if (!spaced) return out
  for (const part of spaced.split(/\s+/)) {
    const token = part.toLowerCase()
    if (token.length > 0) out.push(token)
  }
  return out
}

/** 轻量词形归一：仅用于包名/工具名 token 匹配，避免 jobs/skills 这类复数差异。 */
export function stemToken(token: string): string {
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1)
  return token
}

export function toolNameTokens(toolName: string): string[] {
  return splitTokens(toolName).map(stemToken)
}

/** 多词工具名（含 camelCase）在源码里的精确标识符噪声显著低于 read/write/edit 这类单词名。 */
export function isDistinctiveToolName(toolName: string): boolean {
  return toolNameTokens(toolName).length >= 2
}

/** 包名 → 判别 token（去掉 npm scope、`dsh-` 前缀与泛化词 tool/plugin）。 */
export function packageTokens(pluginId: string): string[] {
  const bare = pluginId.startsWith('@') ? pluginId.split('/').slice(1).join('/') : pluginId
  const parts = bare.split('/')
  let tokens = splitTokens(parts[0] ?? '').map(stemToken)
  if (tokens[0] === 'dsh') tokens = tokens.slice(1)
  return tokens.filter((t) => t.length >= 2 || /^[a-z0-9]$/.test(t))
}

const GENERIC_PACKAGE_TOKENS = new Set(['tool', 'plugin'])

export function prefixScore(pluginId: string, toolName: string): number {
  const tokens = packageTokens(pluginId)
  if (tokens.length === 0) return 0
  const toolTokens = toolNameTokens(toolName)
  if (toolTokens.length === 0) return 0
  const distinctive = tokens.filter((t) => !GENERIC_PACKAGE_TOKENS.has(t))
  const probe = distinctive.length > 0 ? distinctive : tokens
  if (probe.length === 0) return 0
  let score = 0
  const joined = probe.join('_')
  const toolJoined = toolTokens.join('_')
  // 包名判别 token 构成工具名完整前缀（schedule_* → dsh-tool-schedule；web_fetch → dsh-tool-web）
  if (toolJoined === joined || toolJoined.startsWith(`${joined}_`)) score += 10
  // 判别 token 从工具名首 token 起连续出现（仅首位，避免 create_skill 被后缀 skill 包名抢走）
  if (probe.length <= toolTokens.length) {
    let prefixSeq = true
    for (let j = 0; j < probe.length; j += 1) {
      if (toolTokens[j] !== probe[j]) {
        prefixSeq = false
        break
      }
    }
    if (prefixSeq) score += 6
  }
  // 仅当包名首 token 与工具名首 token 相同才加首 token 分；不再让包名中任意位置 token 命中首 token。
  if (probe[0] === toolTokens[0]) {
    score += 3
    if (probe.length === 1) score += 3
  } else if (probe.length === 2 && probe[1] === toolTokens[0] && toolTokens.length >= 2) {
    // 紧凑两段包尾 token 作为工具前缀（vault_* → @me/dsh-token-vault）；长包名不享受此兜底。
    score += 3
  }
  let overlap = 0
  for (const t of probe) if (toolTokens.includes(t)) overlap += 1
  score += Math.min(overlap, 3)
  // 包名显式带 `tool` 段（dsh-tool-web）比同名服务包（dsh-web）更可能是工具提供者；
  // 同时作为“强工具包前缀”判定依据，用于挡住无关插件源码里的偶然工具名提及。
  if (tokens.includes('tool') && score >= 3) score += 4
  return score
}

/** 生成工具名的 PascalCase 形式（read_image → ReadImage）。 */
export function toolPascalName(toolName: string): string {
  return splitTokens(toolName)
    .map((t) => (t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}` : ''))
    .join('')
}

const HELPER_SUFFIXES = [
  'Tool',
  'Agent',
  'Handler',
  'Transport',
  'Runtime',
  'Registry',
  'Toolkit',
  'Provider',
] as const

export function hasBoundaryAt(text: string, index: number): boolean {
  return index >= text.length || !isIdentChar(text.charCodeAt(index))
}

/**
 * 识别注册式命名标识符（通用命名约定启发式，不绑定具体插件/工具）：
 * - `register` 前缀允许直接匹配（`registerWaitAgent` / `registerListAgents`）；
 * - 其余泛动词必须带工具语义后缀（`applyReadTool` / `applyApplyPatchTool` / `createRunCodeTransport`），
 *   拒绝 `createSkill`、`makeReadImage`、`createReadStream`、`createWriteStream` 这类普通业务 helper。
 */
export function hasRegistrationStyleMatch(corpus: string, toolName: string): boolean {
  if (!corpus || !toolName) return false
  const pascal = toolPascalName(toolName)
  if (!pascal) return false
  const matches = (needle: string, allowBareBoundary: boolean): boolean => {
    let from = 0
    for (;;) {
      const idx = corpus.indexOf(needle, from)
      if (idx < 0) return false
      const before = idx > 0 ? corpus.charCodeAt(idx - 1) : -1
      if (before < 0 || !isIdentChar(before)) {
        const afterIdx = idx + needle.length
        if (allowBareBoundary && hasBoundaryAt(corpus, afterIdx)) return true
        for (const suffix of HELPER_SUFFIXES) {
          if (
            corpus.startsWith(suffix, afterIdx) &&
            hasBoundaryAt(corpus, afterIdx + suffix.length)
          ) {
            return true
          }
        }
      }
      from = idx + 1
    }
  }
  for (const verb of REGISTRATION_VERBS) {
    const registerVerb = verb === 'register'
    if (matches(`${verb}${pascal}`, registerVerb)) return true
    const upper = `${verb.charAt(0).toUpperCase()}${verb.slice(1)}`
    if (matches(`${upper}${pascal}`, registerVerb)) return true
  }
  return false
}

/**
 * effect 标签里的工具名证据：要求工具名位于标签尾部（标识符段），并带注册语义或结构化的
 * `插件.工具名` 形态。这样 `tool-pwsh-persistent`、`skill-filesystem watcher`、
 * `ctx.on("fs/edit-intent")`、`clue agent read route` 这类描述性标签不会被误判为工具注册证据。
 */
export function hasToolLabelEvidence(label: string, toolName: string): boolean {
  if (!label || !toolName) return false
  const trimmed = label.trim()
  if (trimmed === toolName) return true
  // 去尾部括号/引号/空白后，工具名必须位于标签末尾且前一位是分隔符
  const cleaned = trimmed.replace(/[\s()[\]{}'"`.,;:]+$/u, '')
  const tail = cleaned.endsWith(toolName) ? cleaned.slice(0, -toolName.length) : ''
  if (!tail || tail.length === 0) return false
  const last = tail.charCodeAt(tail.length - 1)
  if (isIdentChar(last)) return false
  const registrationLike =
    /(?:^|[^a-z])(?:register|registered|registering|registration|define|defined|mount|mounted|provide|provided|apply|tool|tools)(?![a-z])/i.test(
      cleaned,
    )
  if (registrationLike) return true
  // 结构化的 `<前缀>.<toolName>`（前缀无空白，如 `tool-agent-team.team_task_create`）
  const prefix = tail.replace(/[.:/#-]+$/u, '')
  if (prefix.length > 0 && !/\s/.test(prefix) && tail.endsWith('.')) return true
  return false
}

/**
 * 源码中是否存在工具定义字面量：
 * - 对象属性 `name: 'tool'` / `toolName: "tool"`；
 * - 工具名常量 `const TOOL_NAME = 'tool'` / `const CONNECTOR_TOOL = 'tool'`。
 * 要求引号闭合（避免 `name: "tool:identity"` 这类前缀误命中）。
 */
export function hasToolDefinitionLiteral(corpus: string, toolName: string): boolean {
  if (!corpus || !toolName) return false
  let from = 0
  for (;;) {
    const idx = corpus.indexOf(toolName, from)
    if (idx < 0) return false
    const beforeIdx = idx - 1
    const afterIdx = idx + toolName.length
    const quote = beforeIdx >= 0 ? corpus[beforeIdx] : ''
    const quoted =
      (quote === '"' || quote === "'" || quote === '`') &&
      afterIdx < corpus.length &&
      corpus[afterIdx] === quote
    if (quoted) {
      const windowStart = Math.max(0, idx - 64)
      const before = corpus.slice(windowStart, idx)
      if (
        /(?:^|[^A-Za-z0-9_$])(?:name|toolName|tool_name)\s*:\s*['"`]\s*$/m.test(before) ||
        /(?:^|[^A-Za-z0-9_$])(?:const|let|var)\s+[A-Za-z0-9_$]*tool[A-Za-z0-9_$]*\s*=\s*['"`]\s*$/im.test(
          before,
        ) ||
        // 插件在回调里通过常量注册工具（name: TOOL_NAME），且回调语料含该工具名文本/描述
        /\bname\s*:\s*[A-Z][A-Z0-9_]*TOOL_NAME\b/.test(corpus)
      ) {
        return true
      }
    }
    from = idx + 1
  }
}

/** 描述/提示中反引号精确引用的工具名（如 `web_gui_login`）比普通空格列表中的裸词更可信。 */
export function hasBacktickQuotedReference(corpus: string, toolName: string): boolean {
  return corpus.includes(`\`${toolName}\``)
}
