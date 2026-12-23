/** The two SUPER monitoring engines: activity logs (who did what) and system errors. */

export const LOG_SORTS = ['newest', 'oldest'] as const
export type LogSort = (typeof LOG_SORTS)[number]

export const ACTIVITY_OUTCOMES = ['SUCCESS', 'FAILURE'] as const
export type ActivityOutcome = (typeof ACTIVITY_OUTCOMES)[number]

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

/** A row of the activity list: the detail endpoint adds the heavy `meta` and `userAgent`. */
export type ActivityLogListItem = Omit<ActivityLog, 'meta' | 'userAgent'>

export type ActivityStats = {
  total: number
  last24h: number
  failed24h: number
  activeUsers24h: number
  /** Distinct actions ever recorded — the page's action filter options. */
  actions: string[]
}

export const ERROR_SOURCES = ['API', 'CLIENT', 'JOB', 'PROCESS'] as const
export type ErrorSource = (typeof ERROR_SOURCES)[number]

export const ERROR_SEVERITIES = ['WARNING', 'ERROR', 'CRITICAL'] as const
export type ErrorSeverity = (typeof ERROR_SEVERITIES)[number]

export const ERROR_STATES = ['open', 'resolved'] as const
export type ErrorState = (typeof ERROR_STATES)[number]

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
  /** Only on the detail endpoint. */
  user?: UserRef | null
}

/** A row of the errors list: the detail endpoint adds the heavy `stack` and `meta`. */
export type ErrorLogListItem = Omit<ErrorLog, 'stack' | 'meta' | 'user'>

export type ErrorStats = {
  total: number
  open: number
  openCritical: number
  last24h: number
}
