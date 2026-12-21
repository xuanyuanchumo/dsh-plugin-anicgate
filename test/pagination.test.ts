import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PAGE_SIZES,
  clampPage,
  normalizePageSize,
  pageCountOf,
  pageWindow,
  paginate,
} from '../src/client/pagination.js'

describe('pagination helpers', () => {
  it('normalizes invalid page sizes to safe bounds', () => {
    expect(PAGE_SIZES).toEqual([20, 50, 100])
    expect(DEFAULT_PAGE_SIZE).toBe(20)
    expect(normalizePageSize(Number.NaN)).toBe(DEFAULT_PAGE_SIZE)
    expect(normalizePageSize(0)).toBe(DEFAULT_PAGE_SIZE)
    expect(normalizePageSize(-10)).toBe(DEFAULT_PAGE_SIZE)
    expect(normalizePageSize(3.9)).toBe(3)
    expect(normalizePageSize(10_000)).toBe(MAX_PAGE_SIZE)
  })

  it('computes page counts with an empty floor of one page', () => {
    expect(pageCountOf(0, 20)).toBe(1)
    expect(pageCountOf(-5, 20)).toBe(1)
    expect(pageCountOf(1, 20)).toBe(1)
    expect(pageCountOf(20, 20)).toBe(1)
    expect(pageCountOf(21, 20)).toBe(2)
    expect(pageCountOf(100, 20)).toBe(5)
  })

  it('clamps page numbers to the valid range', () => {
    expect(clampPage(0, 5)).toBe(1)
    expect(clampPage(-1, 5)).toBe(1)
    expect(clampPage(3, 5)).toBe(3)
    expect(clampPage(9, 5)).toBe(5)
    expect(clampPage(Number.NaN, 5)).toBe(1)
  })

  it('slices first, middle, and last pages with clamped page numbers', () => {
    const items = Array.from({ length: 45 }, (_, i) => i + 1)
    const first = paginate(items, 1, 20)
    expect(first).toMatchObject({ page: 1, pageCount: 3, total: 45, start: 0, end: 20 })
    expect(first.items[0]).toBe(1)
    expect(first.items[19]).toBe(20)

    const middle = paginate(items, 2, 20)
    expect(middle).toMatchObject({ page: 2, pageCount: 3, start: 20, end: 40 })
    expect(middle.items[0]).toBe(21)
    expect(middle.items).toHaveLength(20)

    const last = paginate(items, 99, 20)
    expect(last).toMatchObject({ page: 3, pageCount: 3, start: 40, end: 45 })
    expect(last.items).toEqual([41, 42, 43, 44, 45])
  })

  it('returns a stable empty slice', () => {
    expect(paginate([], 4, 20)).toEqual({
      page: 1,
      pageCount: 1,
      total: 0,
      start: 0,
      end: 0,
      items: [],
    })
  })

  it('keeps page windows within bounds and near the current page', () => {
    expect(pageWindow(1, 1)).toEqual([1])
    expect(pageWindow(2, 3)).toEqual([1, 2, 3])
    expect(pageWindow(1, 10)).toEqual([1, 2, 3, 4, 5])
    expect(pageWindow(5, 10)).toEqual([3, 4, 5, 6, 7])
    expect(pageWindow(10, 10)).toEqual([6, 7, 8, 9, 10])
    expect(pageWindow(99, 10)).toEqual([6, 7, 8, 9, 10])
  })

  it('covers a 500-item list without gaps or duplicates', () => {
    const items = Array.from({ length: 500 }, (_, i) => `tool-${i}`)
    const seen: string[] = []
    let page = 1
    let pageCount = 1
    do {
      const slice = paginate(items, page, 20)
      pageCount = slice.pageCount
      seen.push(...slice.items)
      page += 1
    } while (page <= pageCount)
    expect(pageCount).toBe(25)
    expect(seen).toHaveLength(500)
    expect(new Set(seen).size).toBe(500)
    expect(seen[499]).toBe('tool-499')
  })
})
