import type { ActivityLog, ActivityOutcome, ActivityStats, LogSort } from '@shared/logs'
import type { Page } from '@shared/page'

import { apiRequest } from './api'
import { toQueryString } from './url'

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

export function listActivityLogs(
  query: ActivityLogsQuery,
  signal?: AbortSignal,
): Promise<Page<ActivityLog>> {
  return apiRequest(`${BASE}?${toQueryString(query)}`, { signal })
}

export function getActivityStats(signal?: AbortSignal): Promise<ActivityStats> {
  return apiRequest(`${BASE}/stats`, { signal })
}
