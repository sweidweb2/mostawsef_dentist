import type { LogMeta } from '../../logging/index.js'

export const ERROR_SOURCES = ['API', 'CLIENT', 'JOB', 'PROCESS'] as const
export type ErrorSource = (typeof ERROR_SOURCES)[number]

export const ERROR_SEVERITIES = ['WARNING', 'ERROR', 'CRITICAL'] as const
export type ErrorSeverity = (typeof ERROR_SEVERITIES)[number]

/** Extra facts about a failure. Request info (user, path, request id) is filled in for it. */
export type ErrorReport = {
  source?: ErrorSource
  /** Default: CRITICAL for PROCESS, ERROR otherwise. */
  severity?: ErrorSeverity
  code?: string | null
  status?: number | null
  /** Context that helps debugging — never patient data or secrets (sanitized anyway). */
  meta?: LogMeta
  requestId?: string | null
  userId?: string | null
  path?: string | null
  method?: string | null
}

/**
 * The system-error engine — the only way to write `error_logs`. Logs once to stdout (Pino) and
 * stores the row. Never throws.
 */
export type ErrorReporter = {
  report: (error: unknown, report?: ErrorReport) => Promise<void>
}

type UserRef = { id: string; email: string }

export type ErrorLogDto = {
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
  /** Only on the detail endpoint. */
  user?: UserRef | null
}

export type ErrorStats = {
  total: number
  open: number
  openCritical: number
  last24h: number
}

export type { Paginated } from '../activity-logs/activity-logs.types.js'
