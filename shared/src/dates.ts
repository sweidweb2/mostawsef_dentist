/**
 * Wall-clock date keys — pure, no I/O. The clinic's dates are plain strings: a day is
 * `YYYY-MM-DD`, a month `YYYY-MM`, a time `HH:MM`, and "now" is the machine's local time (the API
 * runs on the clinic's own PC). Both apps build and read keys only through these helpers.
 */

/** `5` → `05`. */
export const pad2 = (n: number) => String(n).padStart(2, '0')

/** `(2026, 1, 5)` → `2026-01-05` (month 1–12). */
export const dayKey = (year: number, month: number, day: number) =>
  `${year}-${pad2(month)}-${pad2(day)}`

/** `(2026, 1)` → `2026-01` (month 1–12). */
export const monthKey = (year: number, month: number) => `${year}-${pad2(month)}`

/** Local `YYYY-MM-DD` of a date. */
export const toDateKey = (d: Date) => dayKey(d.getFullYear(), d.getMonth() + 1, d.getDate())

/** Local `YYYY-MM` of a date. */
export const toMonthKey = (d: Date) => monthKey(d.getFullYear(), d.getMonth() + 1)

/** Local `HH:MM` of a date. */
export const toTimeKey = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`

/** The local wall clock as `{ date: 'YYYY-MM-DD', time: 'HH:MM' }`. */
export function localClock(now: Date): { date: string; time: string } {
  return { date: toDateKey(now), time: toTimeKey(now) }
}

/** `YYYY-MM` → `[year, month 1–12]`. */
export const parseMonthKey = (key: string) => key.split('-').map(Number) as [number, number]

/** The local Date of a `YYYY-MM-DD` / `YYYY-MM` key (noon, so no DST edge). */
export function dateOfKey(key: string): Date {
  const [year, month, day = 1] = key.split('-').map(Number) as [number, number, number?]
  return new Date(year, month - 1, day, 12)
}

/** Number of days of a `YYYY-MM` month. */
export function daysInMonth(key: string): number {
  const [year, month] = parseMonthKey(key)
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** `YYYY-MM` moved by `delta` months. */
export function shiftMonth(key: string, delta: number): string {
  const [year, month] = parseMonthKey(key)
  const index = year * 12 + (month - 1) + delta
  return monthKey(Math.floor(index / 12), (index % 12) + 1)
}
