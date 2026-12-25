import { weekDayOf, WEEKEND_DAYS, WORK_DAYS } from '@shared/calendar-blocks'
import { dateOfKey } from '@shared/dates'

import type { CalendarBlock, CalendarBlockRepeat, WeekDay } from '@/services/calendarBlocks'

/**
 * The form's repeat choices (like a calendar app's): each maps to the API's rule. "Every week"
 * repeats on the chosen date's week day; "custom" is every N days / weeks (on chosen days) /
 * months / years.
 */
export const REPEAT_CHOICES = [
  'none',
  'daily',
  'workDays',
  'weekend',
  'weekly',
  'monthly',
  'yearly',
  'custom',
] as const
export type RepeatChoice = (typeof REPEAT_CHOICES)[number]

/** The unit of a custom repeat ("every 2 weeks"). */
export const REPEAT_UNITS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const
export type RepeatUnit = (typeof REPEAT_UNITS)[number]

/** What the "custom" choice holds. */
export type CustomRepeat = { unit: RepeatUnit; interval: number; days: WeekDay[] }

export type RepeatRule = { repeat: CalendarBlockRepeat; interval: number; weekDays: WeekDay[] }

export const ALL_WEEK_DAYS: readonly WeekDay[] = [0, 1, 2, 3, 4, 5, 6]

const sorted = (days: readonly WeekDay[]) => [...days].sort((a, b) => a - b)
const sameDays = (a: readonly WeekDay[], b: readonly WeekDay[]) =>
  a.length === b.length && sorted(a).every((d, i) => d === sorted(b)[i])

/** The API rule of a choice, for a block starting on `date`. */
export function ruleOf(choice: RepeatChoice, date: string, custom: CustomRepeat): RepeatRule {
  const every = (repeat: CalendarBlockRepeat, weekDays: WeekDay[] = []) => ({
    repeat,
    interval: 1,
    weekDays,
  })
  switch (choice) {
    case 'none':
      return every('NONE')
    case 'daily':
      return every('DAILY')
    case 'workDays':
      return every('WEEKLY', sorted(WORK_DAYS))
    case 'weekend':
      return every('WEEKLY', sorted(WEEKEND_DAYS))
    case 'weekly':
      return every('WEEKLY', [weekDayOf(date)])
    case 'monthly':
      return every('MONTHLY')
    case 'yearly':
      return every('YEARLY')
    case 'custom':
      return {
        repeat: custom.unit,
        interval: custom.interval,
        weekDays: custom.unit === 'WEEKLY' ? sorted(custom.days) : [],
      }
  }
}

/**
 * The choice that shows a stored rule: a preset when it is one (every 1, and for WEEKLY a preset
 * set of days), else "custom".
 */
export function choiceOf(
  block: Pick<CalendarBlock, 'repeat' | 'interval' | 'weekDays' | 'date'>,
): RepeatChoice {
  if (block.repeat === 'NONE') return 'none'
  if (block.interval > 1) return 'custom'
  switch (block.repeat) {
    case 'DAILY':
      return 'daily'
    case 'MONTHLY':
      return 'monthly'
    case 'YEARLY':
      return 'yearly'
    case 'WEEKLY':
      if (sameDays(block.weekDays, WORK_DAYS)) return 'workDays'
      if (sameDays(block.weekDays, WEEKEND_DAYS)) return 'weekend'
      if (sameDays(block.weekDays, [weekDayOf(block.date)])) return 'weekly'
      return 'custom'
  }
}

/** The custom fields a stored rule opens with (a preset opens custom as every 1 week). */
export function customOf(
  block: Pick<CalendarBlock, 'repeat' | 'interval' | 'weekDays'>,
  date: string,
): CustomRepeat {
  if (block.repeat === 'NONE') return { unit: 'WEEKLY', interval: 1, days: [weekDayOf(date)] }
  return {
    unit: block.repeat,
    interval: block.interval,
    days: block.repeat === 'WEEKLY' ? block.weekDays : [weekDayOf(date)],
  }
}

/** Week day names in the UI language (`short` for the day toggles). */
export function weekDayName(day: WeekDay, intl: string, width: 'long' | 'short' = 'long') {
  // 2026-01-04 is a Sunday: + day lands on the wanted week day.
  return new Intl.DateTimeFormat(intl, { weekday: width }).format(dateOfKey(`2026-01-0${4 + day}`))
}

/**
 * `Mon–Fri` / `Sat–Sun` / `Mon, Wed` — the days in the order given; a run of following days
 * (Saturday → Sunday wraps) is shown as a range.
 */
export function daysLabel(days: readonly WeekDay[], intl: string) {
  const names = days.map((d) => weekDayName(d, intl, 'short'))
  const isRun = days.every((d, i) => i === 0 || d === (days[i - 1]! + 1) % 7)
  return isRun && days.length > 1 ? `${names[0]}–${names[names.length - 1]}` : names.join(', ')
}
