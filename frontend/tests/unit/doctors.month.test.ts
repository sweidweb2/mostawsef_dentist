import { daysInMonth, shiftMonth, toMonthKey } from '@shared/dates'
import { describe, expect, it } from 'vitest'

import { countTicks, dayTicks, formatMonth } from '../../src/features/clinic/doctors/month'

describe('doctors month helpers', () => {
  it('builds a local YYYY-MM key', () => {
    expect(toMonthKey(new Date(2026, 0, 31))).toBe('2026-01')
  })

  it('shifts across year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-03', -15)).toBe('2024-12')
    expect(shiftMonth('2026-03', 0)).toBe('2026-03')
  })

  it('knows month lengths, leap years included', () => {
    expect(daysInMonth('2026-02')).toBe(28)
    expect(daysInMonth('2028-02')).toBe(29)
    expect(daysInMonth('2026-12')).toBe(31)
  })

  it('formats the month name', () => {
    expect(formatMonth('2026-01')).toBe('January 2026')
  })
})

describe('chart ticks', () => {
  it('keeps a 0..4 axis for an empty month', () => {
    expect(countTicks(0)).toEqual([0, 1, 2, 3, 4])
  })

  it('uses integer steps that cover the max with at most 6 ticks', () => {
    expect(countTicks(7)).toEqual([0, 2, 4, 6, 8])
    expect(countTicks(23)).toEqual([0, 5, 10, 15, 20, 25])
    for (const max of [1, 9, 13, 48, 99, 240]) {
      const ticks = countTicks(max)
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(max)
      expect(ticks.length).toBeLessThanOrEqual(6)
    }
  })

  it('labels day 1, every 5th day and the last day', () => {
    expect(dayTicks(31)).toEqual([1, 5, 10, 15, 20, 25, 31])
    expect(dayTicks(28)).toEqual([1, 5, 10, 15, 20, 25, 28])
    expect(dayTicks(30)).toEqual([1, 5, 10, 15, 20, 25, 30])
  })
})
