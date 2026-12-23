import type { ErrorSeverity, ErrorSource } from '../../../../shared/src/logs.js'
import type { LogMeta } from '../../logging/index.js'

export type {
  ErrorLog as ErrorLogDto,
  ErrorLogListItem as ErrorLogListDto,
  ErrorSeverity,
  ErrorSource,
  ErrorStats,
} from '../../../../shared/src/logs.js'
export { ERROR_SEVERITIES, ERROR_SOURCES, ERROR_STATES } from '../../../../shared/src/logs.js'
export type { Page as Paginated } from '../../../../shared/src/page.js'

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
