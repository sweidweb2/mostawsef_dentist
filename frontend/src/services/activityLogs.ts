import type { ActivityLog, ActivityOutcome, ActivityStats, LogSort } from '@shared/logs'
import type { Page } from '@shared/page'

import { apiRequest } from './api'

export type { ActivityLog, ActivityOutcome, ActivityStats, LogSort } from '@shared/logs'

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
): Promise<Page<ActivityLog>> {
  return apiRequest(`${BASE}?${toQueryString(query)}`, { signal })
}

export function getActivityStats(signal?: AbortSignal): Promise<ActivityStats> {
  return apiRequest(`${BASE}/stats`, { signal })
}
