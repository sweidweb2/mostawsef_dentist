import type { LogMeta } from '../../logging/index.js'

export const ACTIVITY_OUTCOMES = ['SUCCESS', 'FAILURE'] as const
export type ActivityOutcome = (typeof ACTIVITY_OUTCOMES)[number]

/**
 * Known actions — `<area>.<verb>` / `<entity>.<verb>`. Add new ones here so the names stay
 * consistent across modules (the SUPER page filters by them).
 */
export const ActivityActions = {
  AUTH_REGISTER: 'auth.register',
  AUTH_LOGIN: 'auth.login',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_TOKEN_REUSE: 'auth.token-reuse',
  DOCTOR_CREATE: 'doctor.create',
  DOCTOR_UPDATE: 'doctor.update',
  DOCTOR_DELETE: 'doctor.delete',
  WORK_CATEGORY_CREATE: 'work-category.create',
  WORK_CATEGORY_UPDATE: 'work-category.update',
  WORK_CATEGORY_DELETE: 'work-category.delete',
  APPOINTMENT_CREATE: 'appointment.create',
  APPOINTMENT_UPDATE: 'appointment.update',
  APPOINTMENT_DELETE: 'appointment.delete',
  ERROR_LOG_RESOLVE: 'error-log.resolve',
  ERROR_LOG_REOPEN: 'error-log.reopen',
  SYSTEM_MAINTENANCE: 'system.maintenance',
} as const

export type ActivityAction = (typeof ActivityActions)[keyof typeof ActivityActions]

/** What a caller hands the engine. Request info (user, ip, request id) is filled in for it. */
export type ActivityEvent = {
  action: ActivityAction
  entity?: string | null
  entityId?: string | null
  outcome?: ActivityOutcome
  /** Overrides the signed-in user (e.g. login, where nobody is authenticated yet). */
  userId?: string | null
  /** Ids, counts, reasons — never patient data or secrets (sanitized anyway). */
  meta?: LogMeta
}

/** The activity engine — the only way to write `activity_logs`. Never throws. */
export type ActivityLogger = {
  record: (event: ActivityEvent) => Promise<void>
}

export type ActivityLogDto = {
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
  /** Distinct actions ever recorded — the page's action filter options. */
  actions: string[]
}

export type Paginated<T> = {
  data: T[]
  meta: { page: number; limit: number; total: number }
}
