import { describe, expect, it } from 'vitest'

import {
  choiceOf,
  daysLabel,
  REPEAT_CHOICES,
  ruleOf,
  weekDayName,
} from '../../src/features/clinic/calendar-blocks/repeat'

// 2026-12-22 is a Tuesday.
const DATE = '2026-12-22'

describe('calendar block repeat choices', () => {
  it('maps each choice to the API rule and back', () => {
    for (const choice of REPEAT_CHOICES) {
      const rule = ruleOf(choice, DATE, { unit: 'WEEKLY', interval: 2, days: [1, 3] })
      expect(choiceOf({ ...rule, date: DATE })).toBe(choice)
    }
    const none = { unit: 'WEEKLY' as const, interval: 1, days: [] }
    expect(ruleOf('workDays', DATE, none)).toEqual({
      repeat: 'WEEKLY',
      interval: 1,
      weekDays: [1, 2, 3, 4, 5],
    })
    expect(ruleOf('weekend', DATE, none)).toEqual({
      repeat: 'WEEKLY',
      interval: 1,
      weekDays: [0, 6],
    })
    expect(ruleOf('weekly', DATE, none)).toEqual({ repeat: 'WEEKLY', interval: 1, weekDays: [2] })
    expect(ruleOf('custom', DATE, { unit: 'MONTHLY', interval: 3, days: [1] })).toEqual({
      repeat: 'MONTHLY',
      interval: 3,
      weekDays: [],
    })
  })

  it('a stored week-day set that matches a preset shows as that preset', () => {
    expect(choiceOf({ repeat: 'WEEKLY', interval: 1, weekDays: [5, 4, 3, 2, 1], date: DATE })).toBe(
      'workDays',
    )
    expect(choiceOf({ repeat: 'WEEKLY', interval: 1, weekDays: [2, 4], date: DATE })).toBe('custom')
    // Every 2 days is no preset.
    expect(choiceOf({ repeat: 'DAILY', interval: 2, weekDays: [], date: DATE })).toBe('custom')
  })

  it('names week days in the UI language and lists ranges compactly', () => {
    expect(weekDayName(5, 'en-US')).toBe('Friday')
    expect(weekDayName(0, 'en-US', 'short')).toBe('Sun')
    expect(daysLabel([1, 2, 3, 4, 5], 'en-US')).toBe('Mon–Fri')
    // The weekend wraps from Saturday to Sunday.
    expect(daysLabel([6, 0], 'en-US')).toBe('Sat–Sun')
    expect(daysLabel([1, 3], 'en-US')).toBe('Mon, Wed')
  })
})
