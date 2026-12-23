import { QueryClient } from '@tanstack/react-query'

/**
 * Server state lives in TanStack Query — one cache per app, keyed by `queryKeys`.
 * Zustand stays for client/UI state only.
 *
 * - No automatic retries: a failed load shows the screen's "Try again"; `ApiError`s are already
 *   reported by the API client.
 * - No refetch on window focus: one desktop window, data only changes through this app.
 * - Every mount of a screen refetches (staleTime 0), so a screen never shows stale data for long.
 */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  })
}

export const queryClient = createQueryClient()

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
  },
  /** Works linked to an appointment (`/appointments/:id/visits`). */
  visits: {
    all: ['visits'] as const,
    list: (appointmentId: string) => ['visits', appointmentId] as const,
  },
  activityLogs: {
    list: (query: object) => ['activity-logs', 'list', query] as const,
    stats: () => ['activity-logs', 'stats'] as const,
  },
  errorLogs: {
    all: ['error-logs'] as const,
    list: (query: object) => ['error-logs', 'list', query] as const,
    stats: () => ['error-logs', 'stats'] as const,
    detail: (id: string) => ['error-logs', 'detail', id] as const,
  },
  backups: {
    all: ['backups'] as const,
    list: (query: object) => ['backups', 'list', query] as const,
    stats: () => ['backups', 'stats'] as const,
  },
} as const
