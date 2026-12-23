/** Day/month grid helpers for the accounting pages (wall-clock keys from `@shared/dates`). */
import { dayKey, daysInMonth, monthKey, parseMonthKey } from '@shared/dates'

/** The key when it is a real month (`YYYY-MM`, month 1-12, year 2000-2100), else null. */
export function validMonthKey(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return null
  const [year, month] = parseMonthKey(value)
  return year >= 2000 && year <= 2100 && month >= 1 && month <= 12 ? value : null
}

/** Every day of a month, as keys. */
export function daysOfMonth(key: string): string[] {
  const [year, month] = parseMonthKey(key)
  return Array.from({ length: daysInMonth(key) }, (_, i) => dayKey(year, month, i + 1))
}

/** The 12 months of a year, as keys. */
export const monthsOfYear = (year: number) =>
  Array.from({ length: 12 }, (_, i) => monthKey(year, i + 1))

/** A key is a day (`YYYY-MM-DD`) rather than a month. */
export const isDayKey = (key: string) => key.length === 10
