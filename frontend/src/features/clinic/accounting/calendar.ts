/** Pure day/month helpers for the accounting grids (wall-clock keys, no time zones). */
const pad = (n: number) => String(n).padStart(2, '0')

export const dayKey = (year: number, month: number, day: number) =>
  `${year}-${pad(month)}-${pad(day)}`

export const monthKey = (year: number, month: number) => `${year}-${pad(month)}`

/** Local `YYYY-MM-DD` / `YYYY-MM` of a date. */
export const todayKey = (now: Date) => dayKey(now.getFullYear(), now.getMonth() + 1, now.getDate())
export const thisMonthKey = (now: Date) => monthKey(now.getFullYear(), now.getMonth() + 1)

/** `YYYY-MM` → `[year, month 1–12]`. */
export const parseMonthKey = (key: string) => key.split('-').map(Number) as [number, number]

/** The key when it is a real month (`YYYY-MM`, month 1-12, year 2000-2100), else null. */
export function validMonthKey(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return null
  const [year, month] = parseMonthKey(value)
  return year >= 2000 && year <= 2100 && month >= 1 && month <= 12 ? value : null
}

/** The local Date of a `YYYY-MM-DD` / `YYYY-MM` key (noon, so no DST edge). */
export function dateOf(key: string): Date {
  const [year, month, day = 1] = key.split('-').map(Number) as [number, number, number?]
  return new Date(year, month - 1, day, 12)
}

/** Every day of a month, as keys. */
export function daysOfMonth(key: string): string[] {
  const [year, month] = parseMonthKey(key)
  const count = new Date(year, month, 0).getDate()
  return Array.from({ length: count }, (_, i) => dayKey(year, month, i + 1))
}

/** The 12 months of a year, as keys. */
export const monthsOfYear = (year: number) =>
  Array.from({ length: 12 }, (_, i) => monthKey(year, i + 1))

/** A key is a day (`YYYY-MM-DD`) rather than a month. */
export const isDayKey = (key: string) => key.length === 10
