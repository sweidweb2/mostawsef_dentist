import { describe, expect, it } from 'vitest'

import {
  formatPrice,
  matchesSearch,
  parsePrice,
  splitIntoColumns,
} from '@/features/clinic/settings/price'

describe('formatPrice', () => {
  it('drops cents on whole amounts and keeps two digits otherwise', () => {
    expect(formatPrice(25)).toBe('$25')
    expect(formatPrice(30.5)).toBe('$30.50')
    expect(formatPrice(1250)).toBe('$1,250')
  })
})

describe('parsePrice', () => {
  it('accepts plain amounts with up to 2 decimals', () => {
    expect(parsePrice(' 25 ')).toBe(25)
    expect(parsePrice('30.5')).toBe(30.5)
    expect(parsePrice('1,250.75')).toBe(1250.75)
    expect(parsePrice('0')).toBe(0)
  })

  it('rejects anything else', () => {
    for (const text of ['', 'abc', '-5', '1.234', '1e3', '.5', '99999999999']) {
      expect(parsePrice(text)).toBeNull()
    }
  })
})

describe('splitIntoColumns', () => {
  it('fills columns top-to-bottom in order, near-equal', () => {
    expect(splitIntoColumns([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]])
    expect(splitIntoColumns([1, 2, 3, 4, 5, 6], 3)).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ])
  })

  it('drops empty columns', () => {
    expect(splitIntoColumns([1, 2], 3)).toEqual([[1], [2]])
    expect(splitIntoColumns([], 3)).toEqual([])
  })
})

describe('matchesSearch', () => {
  it('matches Latin case-insensitively and Arabic substrings', () => {
    expect(matchesSearch('رصة بيضاء comp', 'COMP')).toBe(true)
    expect(matchesSearch('قلع ضرس عادي', 'ضرس')).toBe(true)
    expect(matchesSearch('قلع جذور', 'تلبيس')).toBe(false)
    expect(matchesSearch('anything', '  ')).toBe(true)
  })
})
