import { describe, expect, it } from 'vitest'

import { getPageItems, totalPagesFor } from '@/components/data-table'

describe('getPageItems (numbered pagination)', () => {
  it('lists every page when they all fit', () => {
    expect(getPageItems(1, 1)).toEqual([1])
    expect(getPageItems(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('collapses the far end near the start', () => {
    expect(getPageItems(1, 20)).toEqual([1, 2, 3, 4, 5, 'end-ellipsis', 20])
    expect(getPageItems(4, 20)).toEqual([1, 2, 3, 4, 5, 'end-ellipsis', 20])
  })

  it('shows both ellipses in the middle', () => {
    expect(getPageItems(10, 20)).toEqual([1, 'start-ellipsis', 9, 10, 11, 'end-ellipsis', 20])
  })

  it('collapses the near end close to the last page', () => {
    expect(getPageItems(17, 20)).toEqual([1, 'start-ellipsis', 16, 17, 18, 19, 20])
    expect(getPageItems(20, 20)).toEqual([1, 'start-ellipsis', 16, 17, 18, 19, 20])
  })

  it('always keeps the same width once collapsed', () => {
    for (let page = 1; page <= 30; page++) expect(getPageItems(page, 30)).toHaveLength(7)
  })

  it('clamps an out-of-range current page', () => {
    expect(getPageItems(99, 20)).toEqual(getPageItems(20, 20))
  })
})

describe('totalPagesFor', () => {
  it('rounds up and never goes below one page', () => {
    expect(totalPagesFor(0, 20)).toBe(1)
    expect(totalPagesFor(20, 20)).toBe(1)
    expect(totalPagesFor(21, 20)).toBe(2)
  })
})
