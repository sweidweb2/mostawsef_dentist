/**
 * Starts loading the first week from the route loader, alongside the page's code, instead of
 * waiting for FullCalendar to mount and report its dates. The load goes into the range cache, so
 * the page shares it when its first range matches; a miss (other locale, other view) just loads
 * as usual.
 */
import { toDateKey } from '@shared/appointment-status'

import { useLocaleStore } from '@/stores/localeStore'

import { type DateRange, prefetchRange } from './rangeCache'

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

/**
 * Route loader side: fire the request — one doctor's week for their calendar, every doctor's for
 * the doctors page. A failure is reported by the page that uses this load.
 */
export function prefetchCurrentWeek(doctorId = '') {
  prefetchRange(currentWeekRange(), doctorId)
}
