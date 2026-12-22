import { type LogSort, type Paginated, toQueryString } from './activityLogs'
import { apiRequest } from './api'

export type ErrorSource = 'API' | 'CLIENT' | 'JOB' | 'PROCESS'
export type ErrorSeverity = 'WARNING' | 'ERROR' | 'CRITICAL'
export type ErrorState = 'open' | 'resolved'

type UserRef = { id: string; email: string }

export type ErrorLog = {
  id: string
  source: ErrorSource
  severity: ErrorSeverity
  name: string | null
  code: string | null
  message: string
  stack: string | null
  path: string | null
  method: string | null
  status: number | null
  meta: unknown
  requestId: string | null
  userId: string | null
  createdAt: string
  resolvedAt: string | null
  resolvedBy: UserRef | null
  /** Detail endpoint only. */
  user?: UserRef | null
}

export type ErrorStats = {
  total: number
  open: number
  openCritical: number
  last24h: number
}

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
): Promise<Paginated<ErrorLog>> {
  return apiRequest(`${BASE}?${toQueryString(query)}`, { signal })
}

export function getErrorStats(signal?: AbortSignal): Promise<ErrorStats> {
  return apiRequest(`${BASE}/stats`, { signal })
}

export function getErrorLog(id: string, signal?: AbortSignal): Promise<ErrorLog> {
  return apiRequest(`${BASE}/${encodeURIComponent(id)}`, { signal })
}

export function setErrorResolved(id: string, resolved: boolean): Promise<ErrorLog> {
  return apiRequest(`${BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ resolved }),
  })
}
