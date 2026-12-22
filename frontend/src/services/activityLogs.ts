import { apiRequest } from './api'

export type ActivityOutcome = 'SUCCESS' | 'FAILURE'

export type ActivityLog = {
  id: string
  action: string
  entity: string | null
  entityId: string | null
  outcome: ActivityOutcome
  meta: unknown
  ip: string | null
  userAgent: string | null
  requestId: string | null
  createdAt: string
  user: { id: string; email: string; role: string } | null
}

export type ActivityStats = {
  total: number
  last24h: number
  failed24h: number
  activeUsers24h: number
  /** Every action recorded so far — the action filter options. */
  actions: string[]
}

export type LogSort = 'newest' | 'oldest'

export type ActivityLogsQuery = {
  page: number
  limit: number
  q?: string
  action?: string
  outcome?: ActivityOutcome
  /** ISO date-times. */
  from?: string
  to?: string
  sort?: LogSort
}

export type Paginated<T> = {
  data: T[]
  meta: { page: number; limit: number; total: number }
}

const BASE = '/activity-logs'

/** Query string from defined, non-empty values only. */
export function toQueryString(query: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  return params.toString()
}

export function listActivityLogs(
  query: ActivityLogsQuery,
  signal?: AbortSignal,
): Promise<Paginated<ActivityLog>> {
  return apiRequest(`${BASE}?${toQueryString(query)}`, { signal })
}

export function getActivityStats(signal?: AbortSignal): Promise<ActivityStats> {
  return apiRequest(`${BASE}/stats`, { signal })
}
