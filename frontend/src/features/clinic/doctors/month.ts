/** Pure month + chart-scale helpers for the doctors page (no I/O). */
import type { AppointmentStatus } from '@/services/appointments'

import { STATUS_ORDER } from '../appointments/status'

/** Appointments per day of a month (index 0 = day 1), one series per status. */
export type StatusCounts = Record<AppointmentStatus, number[]>

/** Zero series for every status (a doctor without appointments that month). */
export function emptyCounts(days: number): StatusCounts {
  return Object.fromEntries(
    STATUS_ORDER.map((s) => [s, Array<number>(days).fill(0)]),
  ) as StatusCounts
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Local `YYYY-MM` of a date. */
export const toMonthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`

/** `YYYY-MM` moved by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split('-').map(Number) as [number, number]
  return toMonthKey(new Date(year, mon - 1 + delta, 1))
}

export function daysInMonth(month: string): number {
  const [year, mon] = month.split('-').map(Number) as [number, number]
  return new Date(year, mon, 0).getDate()
}

/** `2026-01` → `January 2026` (`intl`: the BCP 47 tag of the screen's language). */
export function formatMonth(month: string, intl = 'en-US'): string {
  const [year, mon] = month.split('-').map(Number) as [number, number]
  return new Date(year, mon - 1, 1).toLocaleDateString(intl, { month: 'long', year: 'numeric' })
}

/** `2026-01`, day 5 → `Mon, Jan 5`. */
export function formatDay(month: string, day: number, intl = 'en-US'): string {
  const [year, mon] = month.split('-').map(Number) as [number, number]
  return new Date(year, mon - 1, day).toLocaleDateString(intl, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

/**
 * Integer y-axis ticks from 0 that cover `max` with at most ~5 steps.
 * A month with no appointments still gets a 0..4 axis so the chart keeps its shape.
 */
export function countTicks(max: number): number[] {
  const top = Math.max(4, Math.ceil(max))
  const step = [1, 2, 5, 10, 20, 25, 50, 100].find((s) => top / s <= 5) ?? Math.ceil(top / 5)
  const ticks: number[] = []
  for (let v = 0; v < top + step; v += step) ticks.push(v)
  return ticks
}

/** Day numbers to label on the x-axis: 1, every 5th, and the last day. */
export function dayTicks(days: number): number[] {
  const ticks = [1]
  for (let d = 5; d < days - 1; d += 5) ticks.push(d)
  ticks.push(days)
  return ticks
}
