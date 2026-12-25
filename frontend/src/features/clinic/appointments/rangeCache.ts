/**
 * The calendar's last server answer per visible range, kept in the app's query cache: going back
 * to a week (or to the page) shows it at once, then reloads it in the background unless it is only
 * seconds old. Any change made from the calendar clears it, so a cached week never hides an edit;
 * signing out clears the whole query cache, so it never reaches the next user.
 *
 * `useAppointments` keeps its own on-screen list (optimistic changes); this is only where the
 * ranges are remembered and loaded, so the route loader's prefetch and the calendar share a load.
 */
import type { Query } from '@tanstack/react-query'

import { queryClient, queryKeys } from '@/lib/query'
import { type Appointment, listAppointments } from '@/services/appointments'

export type DateRange = { from: string; to: string }

/** A cached range younger than this is shown without reloading. */
export const RANGE_FRESH_MS = 30_000
/** Ranges kept (oldest dropped first) — a few weeks of back-and-forth. */
const RANGE_CACHE_LIMIT = 12

const keyOf = (range: DateRange) => queryKeys.appointments.range(range.from, range.to)

// Kept until a change clears them or the limit drops them (not after 5 unobserved minutes).
queryClient.setQueryDefaults(queryKeys.appointments.all, { gcTime: Infinity })

/**
 * Ranges that were loading when a change cleared the cache: their answer may predate the change,
 * so it is never shown from the cache nor shared with a later load, and the range is dropped once
 * that load ends. (They are not removed at once: removing a query cancels its load.)
 */
const dropped = new WeakSet<Query>()

const findRange = (range: DateRange) => queryClient.getQueryCache().find({ queryKey: keyOf(range) })

const rangeQueries = () =>
  queryClient.getQueryCache().findAll({ queryKey: queryKeys.appointments.all })

/** Bumped by every clear, so a load started before a change doesn't cache pre-change data. */
let changes = 0

const remove = (query: Query) => queryClient.getQueryCache().remove(query)

/** Removes the dropped ranges whose load has ended, then the oldest beyond the limit. */
function tidy() {
  const idle = rangeQueries().filter((query) => query.state.fetchStatus === 'idle')
  for (const query of idle.filter((q) => dropped.has(q))) remove(query)
  const kept = idle
    .filter((query) => !dropped.has(query) && query.state.data !== undefined)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
  for (const query of kept.slice(RANGE_CACHE_LIMIT)) remove(query)
}

/** The cached answer for `range`, and whether it may be shown without reloading. */
export function cachedRange(range: DateRange): { data: Appointment[]; isFresh: boolean } | null {
  const query = findRange(range)
  const state = query?.state as Query<Appointment[]>['state'] | undefined
  if (!query || dropped.has(query) || state?.data === undefined) return null
  const isFresh = !state.isInvalidated && Date.now() - state.dataUpdatedAt < RANGE_FRESH_MS
  return { data: state.data, isFresh }
}

/**
 * Loads `range` from the server and remembers it. A load of the same range already on its way
 * (the route loader's prefetch) is shared instead of sent again — unless a change came since it
 * started: then this one asks the server again.
 */
export async function fetchRange(range: DateRange): Promise<Appointment[]> {
  const current = findRange(range)
  if (current && dropped.has(current)) {
    const startedAt = changes
    const data = await listAppointments(range)
    tidy()
    // Remembered once the older load is gone, unless another change came meanwhile.
    if (startedAt === changes && !findRange(range)) {
      queryClient.setQueryData(keyOf(range), data)
    }
    return data
  }
  try {
    return await queryClient.fetchQuery({
      queryKey: keyOf(range),
      queryFn: () => listAppointments(range),
      staleTime: 0,
    })
  } finally {
    tidy()
  }
}

/** Starts loading `range` ahead of the calendar, unless a fresh copy is already cached. */
export function prefetchRange(range: DateRange): void {
  const current = findRange(range)
  if (current && dropped.has(current)) return
  void queryClient
    .prefetchQuery({
      queryKey: keyOf(range),
      queryFn: () => listAppointments(range),
      staleTime: RANGE_FRESH_MS,
    })
    .then(tidy)
}

/** Drops every cached range (after a change; tests reset it between cases). */
export function clearAppointmentsCache() {
  changes++
  for (const query of rangeQueries()) {
    if (query.state.fetchStatus === 'idle') remove(query)
    else dropped.add(query)
  }
}
