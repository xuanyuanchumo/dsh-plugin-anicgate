/**
 * v1.15：列表面板分页纯函数（与 React 无关，便于单测）。
 * 页码从 1 开始；空列表始终返回 page=1 / pageCount=1，避免 UI 出现第 0 页。
 */

/** 可选的每页条数（客户端缓存上限 500，因此不提供超过 100 的选项）。 */
export const PAGE_SIZES = [20, 50, 100] as const

/** 默认每页条数，兼顾首屏密度与分页可读性。 */
export const DEFAULT_PAGE_SIZE = 20

/** 单页条数硬边界，防止外部传入 0 / 负数 / 超大值导致切片异常。 */
export const MAX_PAGE_SIZE = 500

export function normalizePageSize(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PAGE_SIZE
  const size = Math.trunc(value)
  if (size < 1) return DEFAULT_PAGE_SIZE
  return Math.min(MAX_PAGE_SIZE, size)
}

export function pageCountOf(total: number, pageSize: number): number {
  const size = normalizePageSize(pageSize)
  const count = Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0
  return Math.max(1, Math.ceil(count / size))
}

export function clampPage(page: number, pageCount: number): number {
  const max = Math.max(1, Number.isFinite(pageCount) ? Math.trunc(pageCount) : 1)
  if (!Number.isFinite(page)) return 1
  return Math.min(max, Math.max(1, Math.trunc(page)))
}

export interface PageSlice<T> {
  /** 规范化后的当前页（1 起始）。 */
  page: number
  pageCount: number
  total: number
  /** 当前页首条在完整列表中的 0 起始下标。 */
  start: number
  /** 当前页末条在完整列表中的排他下标。 */
  end: number
  items: T[]
}

export function paginate<T>(items: readonly T[], page: number, pageSize: number): PageSlice<T> {
  const size = normalizePageSize(pageSize)
  const total = items.length
  const pageCount = pageCountOf(total, size)
  const current = clampPage(page, pageCount)
  const start = (current - 1) * size
  const end = Math.min(total, start + size)
  return {
    page: current,
    pageCount,
    total,
    start: total === 0 ? 0 : start,
    end,
    items: total === 0 ? [] : items.slice(start, end),
  }
}

/** 生成页码窗口（最多 5 个连续页码，始终贴近首尾与当前页）。 */
export function pageWindow(page: number, pageCount: number, radius = 2): number[] {
  const max = Math.max(1, Number.isFinite(pageCount) ? Math.trunc(pageCount) : 1)
  const current = clampPage(page, max)
  const span = Math.max(0, Math.trunc(radius)) * 2 + 1
  if (max <= span) return Array.from({ length: max }, (_, i) => i + 1)
  let start = Math.max(1, current - Math.trunc(span / 2))
  const end = Math.min(max, start + span - 1)
  start = Math.max(1, end - span + 1)
  return Array.from({ length: end - start + 1 }, (_, i) => start + i)
}
