import type {
  ErrorLog,
  ErrorLogListItem,
  ErrorSeverity,
  ErrorSource,
  ErrorState,
  ErrorStats,
  LogSort,
} from '@shared/logs'
import type { Page } from '@shared/page'

import { apiRequest } from './api'
import { toQueryString, withId } from './url'

export type {
  ErrorLog,
  ErrorLogListItem,
  ErrorSeverity,
  ErrorSource,
  ErrorState,
  ErrorStats,
} from '@shared/logs'

export type ErrorLogsQuery = {
  page: number
  limit: number
  q?: string
  source?: ErrorSource
  severity?: ErrorSeverity
  state?: ErrorState
  from?: string
  to?: string
  sort?: LogSort
}

const BASE = '/error-logs'

export function listErrorLogs(
  query: ErrorLogsQuery,
  signal?: AbortSignal,
): Promise<Page<ErrorLogListItem>> {
  return apiRequest(`${BASE}?${toQueryString(query)}`, { signal })
}

export function getErrorStats(signal?: AbortSignal): Promise<ErrorStats> {
  return apiRequest(`${BASE}/stats`, { signal })
}

export function getErrorLog(id: string, signal?: AbortSignal): Promise<ErrorLog> {
  return apiRequest(withId(BASE, id), { signal })
}

export function setErrorResolved(id: string, resolved: boolean): Promise<ErrorLog> {
  return apiRequest(withId(BASE, id), {
    method: 'PATCH',
    body: JSON.stringify({ resolved }),
  })
}
