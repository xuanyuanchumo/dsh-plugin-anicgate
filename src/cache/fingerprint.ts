import { canonicalize } from '../util/canonical.js'
import { cmpStr } from '../util/text.js'
import { sha256Hex } from './sha256.js'

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/gu

/** token 估算：ceil(CJK 数 × 1.0 + 非 CJK 数 / 3.5)（03 §5.1）。 */
export function estimateTokens(text: string): number {
  const cjk = (text.match(CJK_RE) ?? []).length
  const other = text.length - cjk
  return Math.ceil(cjk + other / 3.5)
}

/** 工具定义摘要（64 bit，16 位 hex）。 */
export function defDigest(input: {
  name: string
  description: string
  parameters: unknown
  keywords: readonly string[]
}): string {
  const body = `tg1:def\0${input.name}\0${canonicalize({
    d: input.description,
    p: input.parameters,
    k: [...input.keywords].sort(cmpStr),
  })}`
  return sha256Hex(body).slice(0, 16)
}

/** 可见集合指纹（128 bit，32 位 hex）：inputs 必须已按 name 升序。 */
export function fingerprint(
  pool: { byName: ReadonlyMap<string, { defDigest: string }> },
  visibleSorted: readonly string[],
): string {
  const body = visibleSorted
    .map((n) => {
      const t = pool.byName.get(n)
      return `${n}\0${t ? t.defDigest : 'missing'}`
    })
    .join('\n')
  return sha256Hex(`tg1:set\0${body}`).slice(0, 32)
}

/** 估算单个工具定义的 token（不含 guidance）。 */
export function estimateToolTokens(input: {
  name: string
  description: string
  parameters: unknown
}): number {
  return estimateTokens(
    `${input.name}\n${input.description}\n${canonicalize(input.parameters ?? {})}`,
  )
}
