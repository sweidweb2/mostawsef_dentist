import { describe, expect, it, vi } from 'vitest'

import { fetchAllPages } from '@/services/pages'

const rows = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ id: `r${from + i}` }))

describe('fetchAllPages', () => {
  it('loads every page after the first, in order', async () => {
    const pages = [rows(1, 100), rows(101, 200), rows(201, 205)]
    const fetchPage = vi.fn(async (page: number) => ({
      data: pages[page - 1]!,
      meta: { page, limit: 100, total: 205 },
    }))

    const all = await fetchAllPages(fetchPage)

    expect(all).toHaveLength(205)
    expect(all[0]?.id).toBe('r1')
    expect(all.at(-1)?.id).toBe('r205')
    expect(fetchPage).toHaveBeenCalledTimes(3)
  })

  it('makes one request when everything fits, and keeps a row seen on two pages once', async () => {
    const single = vi.fn(async () => ({
      data: rows(1, 3),
      meta: { page: 1, limit: 100, total: 3 },
    }))
    expect(await fetchAllPages(single)).toHaveLength(3)
    expect(single).toHaveBeenCalledTimes(1)

    // A row added meanwhile pushed r100 onto page 2 as well.
    const shifted = vi.fn(async (page: number) => ({
      data: page === 1 ? rows(1, 100) : rows(100, 101),
      meta: { page, limit: 100, total: 101 },
    }))
    expect((await fetchAllPages(shifted)).map((r) => r.id)).toHaveLength(101)
  })
})
