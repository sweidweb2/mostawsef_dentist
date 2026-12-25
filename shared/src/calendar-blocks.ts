/**
 * Calendar blocks: free or unavailable time drawn on the appointments calendar, once or
 * repeating (like a calendar app's "repeat"). Visual only — they never refuse an appointment.
 *
 * A block is a series: its first day `date`, wall-clock times, a repeat rule, the last day
 * `repeatUntil` (null = forever) and the days taken out of it (`skipDates`, from "delete only
 * this one" or "edit only this one"). Pure rules, no I/O: the API expands a series with
 * `occurrenceDates`; the form uses the same names for its repeat choices.
 */
import { dayKey } from './dates.js'

export const CALENDAR_BLOCK_KINDS = ['FREE', 'UNAVAILABLE'] as const
export type CalendarBlockKind = (typeof CALENDAR_BLOCK_KINDS)[number]

export const CALENDAR_BLOCK_REPEATS = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const
export type CalendarBlockRepeat = (typeof CALENDAR_BLOCK_REPEATS)[number]

/**
 * Which occurrences of a repeating block an edit or delete applies to: the clicked one only, it
 * and the ones after it, or the whole series.
 */
export const CALENDAR_BLOCK_SCOPES = ['this', 'following', 'all'] as const
export type CalendarBlockScope = (typeof CALENDAR_BLOCK_SCOPES)[number]

/** Week days as `Date.getDay()`: 0 = Sunday … 6 = Saturday. */
export type WeekDay = 0 | 1 | 2 | 3 | 4 | 5 | 6

/**
 * The clinic's weekend, for the "every work day" / "every weekend" repeat choices: Saturday and
 * Sunday (in that order, for labels). The choices store the days themselves, so changing this only
 * changes new choices.
 */
export const WEEKEND_DAYS: readonly WeekDay[] = [6, 0]
export const WORK_DAYS: readonly WeekDay[] = ([0, 1, 2, 3, 4, 5, 6] as const).filter(
  (d) => !WEEKEND_DAYS.includes(d),
)

/**
 * The first day of the clinic's week: Saturday, as the Arabic calendar shows it. "Every N weeks"
 * counts these weeks, so a Saturday + Sunday weekend is always one week (a Sunday start would
 * split it: every 2 weeks would never give a whole weekend).
 */
export const WEEK_START: WeekDay = 6

/** Whether `days` is exactly one of the presets (work days / weekend), in any order. */
export const isPresetWeekDays = (days: readonly WeekDay[]) =>
  [WORK_DAYS, WEEKEND_DAYS].some(
    (preset) => preset.length === days.length && preset.every((d) => days.includes(d)),
  )

/** "Every N days / weeks / months / years": N from 1 to this. */
export const MAX_REPEAT_INTERVAL = 99

/** API shape of a block series. Dates are `YYYY-MM-DD`, times `HH:MM`. */
export type CalendarBlock = {
  id: string
  kind: CalendarBlockKind
  title: string | null
  /** null = the whole clinic. */
  doctor: { id: string; name: string } | null
  /** The first day of the series. */
  date: string
  startTime: string
  endTime: string
  repeat: CalendarBlockRepeat
  /**
   * Every `interval` days / weeks / months / years (1 = every one), counted from `date`. Weeks
   * run Saturday to Friday (`WEEK_START`): every 2 weeks = the week of `date`, then every other
   * week.
   */
  interval: number
  /** For WEEKLY: the days it repeats on, sorted. Empty otherwise. */
  weekDays: WeekDay[]
  /** The last day it may occur on (inclusive); null = no end. */
  repeatUntil: string | null
  /** Days taken out of the series, sorted. */
  skipDates: string[]
  createdAt: string
  updatedAt: string
}

/** One day a block shows on: the calendar's event. */
export type CalendarBlockOccurrence = { date: string; block: CalendarBlock }

/** The rule only (what `occurrenceDates` needs). */
export type BlockRecurrence = Pick<
  CalendarBlock,
  'date' | 'repeat' | 'interval' | 'weekDays' | 'repeatUntil' | 'skipDates'
>

/** `YYYY-MM-DD` ↔ day number since 1970-01-01 (UTC arithmetic: no DST, no local time). */
const toDayNumber = (key: string) => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return Date.UTC(y, m - 1, d) / 86_400_000
}
const fromDayNumber = (n: number) => {
  const d = new Date(n * 86_400_000)
  return dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/** `YYYY-MM-DD` moved by `days`. */
export const addDays = (key: string, days: number) => fromDayNumber(toDayNumber(key) + days)

/** Days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string) => toDayNumber(to) - toDayNumber(from)

/** Week day of a `YYYY-MM-DD` (0 = Sunday). */
export const weekDayOf = (key: string) => ((((toDayNumber(key) + 4) % 7) + 7) % 7) as WeekDay

/**
 * The days of `[from, to)` the series occurs on, in order. A series never occurs before its first
 * day nor after `repeatUntil`, and never on a skipped day.
 */
export function occurrenceDates(rule: BlockRecurrence, from: string, to: string): string[] {
  const first = rule.date > from ? rule.date : from
  const last = rule.repeatUntil !== null && rule.repeatUntil < to ? rule.repeatUntil : null
  const skipped = new Set(rule.skipDates)
  const start = toDayNumber(first)
  // `to` is exclusive; `repeatUntil` inclusive.
  const end = last !== null ? toDayNumber(last) + 1 : toDayNumber(to)
  const days: string[] = []
  for (let n = start; n < end; n++) {
    const key = fromDayNumber(n)
    if (skipped.has(key) || !occursOn(rule, key)) continue
    days.push(key)
  }
  return days
}

/** Week number of a day (weeks start on `WEEK_START`), to compare two days' weeks. */
function weekIndex(key: string): number {
  const n = toDayNumber(key)
  return Math.floor((n - ((weekDayOf(key) - WEEK_START + 7) % 7)) / 7)
}

/**
 * Whether every occurrence of a weekly series moved by `days` can still be told by one rule:
 * with "every N weeks" (N > 1), the first day and each week day must cross into the same number
 * of later / earlier weeks (else some days would land in the wrong week). Every week: always.
 */
export function canShiftWeekly(
  rule: Pick<BlockRecurrence, 'date' | 'interval' | 'weekDays'>,
  days: number,
): boolean {
  if (rule.interval <= 1 || days === 0) return true
  const carry = (day: WeekDay) => Math.floor((((day - WEEK_START + 7) % 7) + days) / 7)
  const dateCarry = carry(weekDayOf(rule.date))
  return rule.weekDays.every((d) => (carry(d) - dateCarry) % rule.interval === 0)
}

const partsOf = (key: string) => key.split('-').map(Number) as [number, number, number]

/** Whether the series falls on `key` (a day on or after its first day). */
function occursOn(rule: BlockRecurrence, key: string): boolean {
  // A missing or bad interval counts as every one.
  const every = rule.interval > 1 ? rule.interval : 1
  const [y0, m0, d0] = partsOf(rule.date)
  const [y, m, d] = partsOf(key)
  switch (rule.repeat) {
    case 'NONE':
      return key === rule.date
    case 'DAILY':
      return (toDayNumber(key) - toDayNumber(rule.date)) % every === 0
    case 'WEEKLY':
      return (
        (weekIndex(key) - weekIndex(rule.date)) % every === 0 &&
        rule.weekDays.includes(weekDayOf(key))
      )
    case 'MONTHLY':
      return d === d0 && ((y - y0) * 12 + (m - m0)) % every === 0
    case 'YEARLY':
      return m === m0 && d === d0 && (y - y0) % every === 0
  }
}
