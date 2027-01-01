/**
 * The calendar's appointments per visible range (and doctor), in the app's query cache: going back
 * to a week shows it at once, then reloads it in the background unless it is only seconds old.
 * Any change made from the calendar marks every range stale, so a cached week never hides an edit;
 * signing out clears the whole query cache, so it never reaches the next user.
 */
import { queryClient, queryKeys } from '@/lib/query'
import { type Appointment, listAppointments } from '@/services/appointments'

export type DateRange = { from: string; to: string }

/** A cached range younger than this is shown without reloading. */
export const RANGE_FRESH_MS = 30_000

/**
 * The query of one range: one doctor's appointments, or every doctor's when `doctorId` is empty
 * (the doctors page counts them). The route loader's prefetch and the calendar share it.
 */
export const rangeQuery = (range: DateRange, doctorId = '') => ({
  queryKey: queryKeys.appointments.range(range.from, range.to, doctorId),
  queryFn: ({ signal }: { signal?: AbortSignal }) =>
    listAppointments({ ...range, doctorId: doctorId || undefined }, signal),
  staleTime: RANGE_FRESH_MS,
})

/** Starts loading `range` ahead of the calendar, unless a fresh copy is already cached. */
export function prefetchRange(range: DateRange, doctorId = ''): void {
  void queryClient.prefetchQuery(rangeQuery(range, doctorId))
}

/** `saved` in the cached range: replaced, or added when the range didn't have it. */
export function upsertInRange(key: readonly unknown[], saved: Appointment) {
  queryClient.setQueryData<Appointment[]>(key, (old) =>
    old?.some((a) => a.id === saved.id)
      ? old.map((a) => (a.id === saved.id ? saved : a))
      : [...(old ?? []), saved],
  )
}

/** Drops `id` from the cached range. */
export function removeFromRange(key: readonly unknown[], id: string) {
  queryClient.setQueryData<Appointment[]>(key, (old) => old?.filter((a) => a.id !== id))
}

/**
 * Marks every cached range stale (after a change): ranges on screen reload now, the others the
 * next time they are shown. `reloadShown: false` leaves the ones on screen as they are (the
 * calendar already shows its own change).
 */
export function clearAppointmentsCache({ reloadShown = true } = {}) {
  void queryClient.invalidateQueries({
    queryKey: queryKeys.appointments.all,
    refetchType: reloadShown ? 'active' : 'none',
  })
}
