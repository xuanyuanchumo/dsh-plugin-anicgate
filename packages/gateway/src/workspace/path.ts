import type { WorkspaceKey } from './types.js'

export interface CanonicalPath {
  readonly canonical: string
  readonly pathTail: string
  readonly kind: 'local' | 'host'
}

export interface CanonicalizeOptions {
  /** Windows/UNC 大小写折叠；默认按平台语义（win32 → true）。 */
  caseFold?: boolean
  /** 展开 `~` 所需的 home 目录；未提供时 `~` 路径视为无事实。 */
  homeDir?: string
}

function segmentsOf(path: string): string[] {
  return path.split('/').filter((s) => s.length > 0)
}

function normalizeSegments(segs: readonly string[]): string[] {
  const out: string[] = []
  for (const seg of segs) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') {
      // 根锚点：绝不弹出根/盘符（同类工程 recency-guard TD-31 教训）
      if (out.length > 0) out.pop()
      continue
    }
    out.push(seg)
  }
  return out
}

/**
 * 规范化工作空间路径（纯函数，平台语义显式）：
 * - 分隔符归一，折叠连续分隔符，`.`/`..` 规范（根锚点不弹出）
 * - Windows 盘符 / UNC 大小写折叠（可配置），去尾斜杠（根除外）
 * - 相对路径、空串、含 NUL → null（视为无事实，不抛错）
 */
export function canonicalizeWorkspacePath(
  raw: string,
  opts: CanonicalizeOptions = {},
): CanonicalPath | null {
  if (typeof raw !== 'string') return null
  let text = raw.trim()
  if (!text || text.includes('\0')) return null
  if (text === '~' || text.startsWith('~/') || text.startsWith('~\\')) {
    if (!opts.homeDir) return null
    const rest = text.slice(1).replace(/^[\\/]+/, '')
    text = opts.homeDir.replace(/[\\/]+$/, '') + (rest ? '/' + rest : '')
  }
  const unified = text.replace(/\\/g, '/')

  let root = ''
  let rest = ''
  let fold = opts.caseFold ?? false

  if (/^[A-Za-z]:/.test(unified)) {
    const drive = unified.slice(0, 2)
    const after = unified.slice(2)
    if (after !== '' && !after.startsWith('/')) return null // `C:foo` 相对盘符 → 无事实
    root = fold ? drive.toLowerCase() : drive
    rest = after
    if (opts.caseFold === undefined) fold = true
    if (fold) root = drive.toLowerCase()
  } else if (unified.startsWith('//')) {
    const segs = segmentsOf(unified)
    if (segs.length < 2) return null
    const host = opts.caseFold === false ? segs[0]! : segs[0]!.toLowerCase()
    const share = opts.caseFold === false ? segs[1]! : segs[1]!.toLowerCase()
    root = `//${host}/${share}`
    rest = '/' + segs.slice(2).join('/')
    fold = opts.caseFold === false ? false : true
  } else if (unified.startsWith('/')) {
    root = '/'
    rest = unified
  } else {
    return null // 相对路径 → 无事实
  }

  const normalized = normalizeSegments(segmentsOf(rest))
  if (fold) {
    for (let i = 0; i < normalized.length; i++) normalized[i] = normalized[i]!.toLowerCase()
  }

  let canonical: string
  if (root === '/') canonical = '/' + normalized.join('/')
  else if (root.startsWith('//'))
    canonical = normalized.length > 0 ? `${root}/${normalized.join('/')}` : root
  else canonical = normalized.length > 0 ? `${root}/${normalized.join('/')}` : `${root}/`

  const allSegments = root === '/' ? normalized : [...segmentsOf(root), ...normalized]
  const tailSegs = normalized.length > 0 ? normalized.slice(-2) : allSegments.slice(-2)
  const truncated = allSegments.length > tailSegs.length
  let pathTail: string
  if (root.startsWith('//')) pathTail = (truncated ? '…/' : '//') + tailSegs.join('/')
  else if (root === '/') pathTail = (truncated ? '…/' : '/') + tailSegs.join('/')
  else pathTail = truncated ? `…/${tailSegs.join('/')}` : canonical

  return { canonical, pathTail, kind: 'local' }
}

/** 构造规范键（host 维度用于远程执行主机）。 */
export function makeWorkspaceKey(canonical: CanonicalPath, hostId?: string): WorkspaceKey {
  if (hostId) {
    return {
      kind: 'host',
      hostId,
      canonical: canonical.canonical,
      pathTail: canonical.pathTail,
      key: `H:${hostId}:${canonical.canonical}`,
    }
  }
  return {
    kind: 'local',
    canonical: canonical.canonical,
    pathTail: canonical.pathTail,
    key: `L:${canonical.canonical}`,
  }
}

/** 解析规范键字符串（仅内部：store profile.key / session 绑定）。 */
export function parseWorkspaceKey(
  key: string,
): { kind: 'local' | 'host'; hostId?: string; canonical: string } | null {
  if (key.startsWith('L:')) return { kind: 'local', canonical: key.slice(2) }
  if (key.startsWith('H:')) {
    const rest = key.slice(2)
    const idx = rest.indexOf(':')
    if (idx <= 0) return null
    return { kind: 'host', hostId: rest.slice(0, idx), canonical: rest.slice(idx + 1) }
  }
  return null
}

/** 最近祖先目录的规范键（matchMode='nearest-ancestor' 用）。 */
export function parentCanonical(canonical: string): string | null {
  if (canonical.startsWith('//')) {
    const segs = segmentsOf(canonical)
    if (segs.length <= 2) return null
    return `//${segs.slice(0, -1).join('/')}`
  }
  if (/^[A-Za-z]:\//.test(canonical)) {
    const drive = canonical.slice(0, 2)
    const segs = segmentsOf(canonical.slice(2))
    if (segs.length === 0) return null
    return segs.length === 1 ? `${drive}/` : `${drive}/${segs.slice(0, -1).join('/')}`
  }
  if (canonical === '/') return null
  const segs = segmentsOf(canonical)
  return segs.length <= 1 ? '/' : '/' + segs.slice(0, -1).join('/')
}
