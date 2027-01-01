import { QueryClient } from '@tanstack/react-query'

/**
 * Server state lives in TanStack Query — one cache per app, keyed by `queryKeys`.
 * Zustand stays for client/UI state only.
 *
 * - No automatic retries: a failed load shows the screen's "Try again"; `ApiError`s are already
 *   reported by the API client.
 * - No refetch on window focus: one desktop window, data only changes through this app.
 * - Every mount of a screen refetches (staleTime 0), so a screen never shows stale data for long —
 *   except the small reference lists below, which only change through their own CRUD.
 */
export function createQueryClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  })
  // Doctors and work categories feed pickers and filters on most screens. They change only
  // through their own create / update / delete, which marks them stale (`useCrudList`), so they
  // can stay fresh between screens instead of reloading on every mount.
  for (const queryKey of REFERENCE_LISTS) {
    client.setQueryDefaults(queryKey, { staleTime: REFERENCE_STALE_MS })
  }
  return client
}

const REFERENCE_STALE_MS = 5 * 60 * 1000

/**
 * Cache keys, grouped by resource. Invalidate a resource with its first segment
 * (e.g. `queryKeys.doctors.all`) after a mutation that changes it.
 */
export const queryKeys = {
  doctors: {
    all: ['doctors'] as const,
    list: () => ['doctors', 'list'] as const,
    /** Doctor picker of the appointment form (`/appointments/lookups/doctors`). */
    options: () => ['doctors', 'options'] as const,
    stats: (month: string) => ['doctors', 'stats', month] as const,
  },
  workCategories: {
    all: ['work-categories'] as const,
    list: () => ['work-categories', 'list'] as const,
  },
  patients: {
    all: ['patients'] as const,
    list: (params: object) => ['patients', 'list', params] as const,
    options: (search: string) => ['patients', 'options', search] as const,
    detail: (id: string) => ['patients', 'detail', id] as const,
    visits: (id: string, params: object) => ['patients', 'visits', id, params] as const,
  },
  works: {
    all: ['works'] as const,
    list: (params: object) => ['works', 'list', params] as const,
    detail: (id: string) => ['works', 'detail', id] as const,
    payments: (id: string, params: object) => ['works', 'payments', id, params] as const,
    timeline: (id: string) => ['works', 'timeline', id] as const,
    // Under `works`: any work write refreshes them.
    patientTeeth: (patientId: string) => ['works', 'teeth', patientId] as const,
    toothHistory: (params: object) => ['works', 'tooth-history', params] as const,
    /** One doctor's works of a month per category (`/doctors/:id/work-stats`). */
    doctorStats: (doctorId: string, month: string) =>
      ['works', 'doctor-stats', doctorId, month] as const,
  },
  /** Money by payment date: a year's days/months, and one day or month in detail. */
  accounting: {
    all: ['accounting'] as const,
    summary: (year: number, group: string) => ['accounting', 'summary', year, group] as const,
    period: (params: object) => ['accounting', 'period', params] as const,
    settings: () => ['accounting', 'settings'] as const,
    settlements: (params: object) => ['accounting', 'settlements', params] as const,
    settlement: (id: string) => ['accounting', 'settlement', id] as const,
  },
  /** Free / unavailable time on the calendar, per visible range. */
  calendarBlocks: {
    all: ['calendar-blocks'] as const,
    range: (from: string, to: string, doctorId: string) =>
      ['calendar-blocks', from, to, doctorId] as const,
  },
  /**
   * The calendar's appointments per visible range and doctor ('' = every doctor's), see
   * `appointments/rangeCache.ts`.
   */
  appointments: {
    all: ['appointments'] as const,
    range: (from: string, to: string, doctorId: string) =>
      ['appointments', 'range', from, to, doctorId] as const,
  },
  /** Works linked to an appointment (`/appointments/:id/visits`). */
  visits: {
    all: ['visits'] as const,
    list: (appointmentId: string) => ['visits', appointmentId] as const,
  },
  activityLogs: {
    list: (query: object) => ['activity-logs', 'list', query] as const,
    stats: () => ['activity-logs', 'stats'] as const,
    detail: (id: string) => ['activity-logs', 'detail', id] as const,
  },
  errorLogs: {
    all: ['error-logs'] as const,
    list: (query: object) => ['error-logs', 'list', query] as const,
    stats: () => ['error-logs', 'stats'] as const,
    detail: (id: string) => ['error-logs', 'detail', id] as const,
  },
  /** The desktop app's updater (via `window.desktop`, not the REST API). */
  appUpdates: {
    status: () => ['app-updates', 'status'] as const,
  },
  backups: {
    all: ['backups'] as const,
    list: (query: object) => ['backups', 'list', query] as const,
    stats: () => ['backups', 'stats'] as const,
    settings: () => ['backups', 'settings'] as const,
  },
} as const

/** Not `doctors.stats`: those counts move with every appointment change. */
const REFERENCE_LISTS = [
  queryKeys.doctors.list(),
  queryKeys.doctors.options(),
  queryKeys.workCategories.list(),
]

export const queryClient = createQueryClient()
