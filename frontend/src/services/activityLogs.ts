import type {
  ActivityLog,
  ActivityLogListItem,
  ActivityOutcome,
  ActivityStats,
  LogSort,
} from '@shared/logs'
import type { Page } from '@shared/page'

import { apiRequest } from './api'
import { toQueryString, withId } from './url'

export type {
  ActivityLog,
  ActivityLogListItem,
  ActivityOutcome,
  ActivityStats,
  LogSort,
} from '@shared/logs'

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
): Promise<Page<ActivityLogListItem>> {
  return apiRequest(`${BASE}?${toQueryString(query)}`, { signal })
}

export function getActivityStats(signal?: AbortSignal): Promise<ActivityStats> {
  return apiRequest(`${BASE}/stats`, { signal })
}

/** One record with its heavy fields (context, device), which list rows leave out. */
export function getActivityLog(id: string, signal?: AbortSignal): Promise<ActivityLog> {
  return apiRequest(withId(BASE, id), { signal })
}
