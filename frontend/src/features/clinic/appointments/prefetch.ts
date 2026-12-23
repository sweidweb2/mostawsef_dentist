/**
 * Starts loading the calendar's first week from the route loader, alongside the calendar's code,
 * instead of waiting for FullCalendar to mount and report its dates. `useAppointments` takes the
 * result when its first range matches; a miss (other locale, other view) just loads as usual.
 */
import { toDateKey } from '@shared/appointment-status'

import { type Appointment, listAppointments } from '@/services/appointments'
import { useLocaleStore } from '@/stores/localeStore'

import type { DateRange } from './useAppointments'

/** A prefetch older than this is not used (the calendar mounts well within it). */
const MAX_AGE_MS = 10_000

let pending: { key: string; at: number; promise: Promise<Appointment[]> } | null = null

const rangeKey = (range: DateRange) => `${range.from}/${range.to}`

/**
 * The week `timeGridWeek` opens on today: FullCalendar starts it on Sunday in English and on
 * Saturday with its Arabic locale. `to` is exclusive, like the calendar's `datesSet` end.
 */
export function currentWeekRange(locale = useLocaleStore.getState().clinicLocale): DateRange {
  const firstDay = locale === 'ar' ? 6 : 0
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - ((start.getDay() - firstDay + 7) % 7))
  const end = new Date(start)
  end.setDate(start.getDate() + 7)
  return { from: toDateKey(start), to: toDateKey(end) }
}

/** Route loader side: fire the request and keep its promise for the calendar. */
export function prefetchCurrentWeek() {
  const range = currentWeekRange()
  const promise = listAppointments(range)
  // The calendar reports the error if it uses this load; an unused failure is ignored.
  promise.catch(() => {})
  pending = { key: rangeKey(range), at: Date.now(), promise }
}

/** Hook side: the prefetched load of `range`, once, if it is still fresh. */
export function takePrefetched(range: DateRange): Promise<Appointment[]> | null {
  const hit = pending && pending.key === rangeKey(range) && Date.now() - pending.at < MAX_AGE_MS
  const promise = hit ? pending!.promise : null
  pending = null
  return promise
}
