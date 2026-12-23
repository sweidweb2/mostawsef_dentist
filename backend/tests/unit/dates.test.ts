/** Wall-clock key helpers shared by both apps (`shared/src/dates.ts`). */
import { describe, expect, it } from 'vitest'

import {
  dateOfKey,
  dayKey,
  daysInMonth,
  localClock,
  monthKey,
  parseMonthKey,
  shiftMonth,
  toDateKey,
  toMonthKey,
  toTimeKey,
} from '../../../shared/src/dates.js'
import { monthRange } from '../../src/modules/doctors/doctors.service.js'

const NOW = new Date(2026, 0, 5, 9, 7) // local 2026-01-05 09:07

describe('shared date keys', () => {
  it('builds zero-padded keys', () => {
    expect(dayKey(2026, 1, 5)).toBe('2026-01-05')
    expect(monthKey(2026, 12)).toBe('2026-12')
    expect(toDateKey(NOW)).toBe('2026-01-05')
    expect(toMonthKey(NOW)).toBe('2026-01')
    expect(toTimeKey(NOW)).toBe('09:07')
    expect(localClock(NOW)).toEqual({ date: '2026-01-05', time: '09:07' })
  })

  it('parses keys back to local dates at noon', () => {
    expect(parseMonthKey('2026-03')).toEqual([2026, 3])
    expect(dateOfKey('2026-03-09')).toEqual(new Date(2026, 2, 9, 12))
    expect(dateOfKey('2026-03')).toEqual(new Date(2026, 2, 1, 12))
  })

  it('knows month lengths, leap years included', () => {
    expect(daysInMonth('2026-02')).toBe(28)
    expect(daysInMonth('2028-02')).toBe(29)
    expect(daysInMonth('2026-04')).toBe(30)
    expect(daysInMonth('2026-12')).toBe(31)
  })

  it('shifts months across year boundaries in both directions', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-03', -15)).toBe('2024-12')
    expect(shiftMonth('2026-03', 24)).toBe('2028-03')
    expect(shiftMonth('2026-03', 0)).toBe('2026-03')
  })

  it('gives the doctors stats the same month range as before', () => {
    for (let month = 1; month <= 12; month += 1) {
      const key = monthKey(2027, month)
      const next = month === 12 ? '2028-01' : monthKey(2027, month + 1)
      const days = new Date(Date.UTC(2027, month, 0)).getUTCDate()
      expect(monthRange(key)).toEqual({ from: `${key}-01`, to: `${next}-01`, daysInMonth: days })
    }
  })
})
