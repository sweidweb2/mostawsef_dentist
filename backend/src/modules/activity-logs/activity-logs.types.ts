import type { ActivityOutcome } from '../../../../shared/src/logs.js'
import type { LogMeta } from '../../logging/index.js'

export type {
  ActivityLog as ActivityLogDto,
  ActivityLogListItem as ActivityLogListDto,
  ActivityOutcome,
  ActivityStats,
} from '../../../../shared/src/logs.js'
export { ACTIVITY_OUTCOMES } from '../../../../shared/src/logs.js'
export type { Page as Paginated } from '../../../../shared/src/page.js'

/**
 * Known actions — `<area>.<verb>` / `<entity>.<verb>`. Add new ones here so the names stay
 * consistent across modules (the SUPER page filters by them).
 */
export const ActivityActions = {
  AUTH_REGISTER: 'auth.register',
  AUTH_LOGIN: 'auth.login',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_TOKEN_REUSE: 'auth.token-reuse',
  AUTH_SETUP: 'auth.setup',
  AUTH_PASSWORD_CHANGE: 'auth.password-change',
  AUTH_PASSWORD_RECOVER: 'auth.password-recover',
  DOCTOR_CREATE: 'doctor.create',
  DOCTOR_UPDATE: 'doctor.update',
  DOCTOR_DELETE: 'doctor.delete',
  WORK_CATEGORY_CREATE: 'work-category.create',
  WORK_CATEGORY_UPDATE: 'work-category.update',
  WORK_CATEGORY_DELETE: 'work-category.delete',
  WORK_CREATE: 'work.create',
  WORK_UPDATE: 'work.update',
  WORK_DELETE: 'work.delete',
  PAYMENT_CREATE: 'payment.create',
  PAYMENT_UPDATE: 'payment.update',
  PAYMENT_DELETE: 'payment.delete',
  /** A doctor's day closed out (total − lab, split doctor / center), or voided to redo it. */
  SETTLEMENT_CREATE: 'settlement.create',
  SETTLEMENT_VOID: 'settlement.void',
  /** The clinic's default doctor / center split changed. */
  ACCOUNTING_SETTINGS_UPDATE: 'accounting.settings-update',
  APPOINTMENT_CREATE: 'appointment.create',
  APPOINTMENT_UPDATE: 'appointment.update',
  APPOINTMENT_DELETE: 'appointment.delete',
  /** Free / unavailable time on the calendar (once or repeating). */
  CALENDAR_BLOCK_CREATE: 'calendar-block.create',
  CALENDAR_BLOCK_UPDATE: 'calendar-block.update',
  CALENDAR_BLOCK_DELETE: 'calendar-block.delete',
  /** A work linked to / unlinked from an appointment. */
  VISIT_CREATE: 'visit.create',
  VISIT_DELETE: 'visit.delete',
  /** A patient created from the appointment form, or corrected from their details page. */
  PATIENT_CREATE: 'patient.create',
  PATIENT_UPDATE: 'patient.update',
  /** A patient deleted with everything that was theirs (each removed row is logged too). */
  PATIENT_DELETE: 'patient.delete',
  ERROR_LOG_RESOLVE: 'error-log.resolve',
  ERROR_LOG_REOPEN: 'error-log.reopen',
  BACKUP_CREATE: 'backup.create',
  BACKUP_DOWNLOAD: 'backup.download',
  BACKUP_DELETE: 'backup.delete',
  /** The clinic data was replaced by a backup's (a data change, unlike the other backup.*). */
  BACKUP_RESTORE: 'backup.restore',
  /** Old automatic backups deleted to keep the configured number. */
  BACKUP_PRUNE: 'backup.prune',
  BACKUP_SETTINGS_UPDATE: 'backup.settings-update',
  /** The admin emptied the clinic data (after a safety backup); the first entry of the new log. */
  DATA_RESET: 'data.reset',
  SYSTEM_MAINTENANCE: 'system.maintenance',
} as const

export type ActivityAction = (typeof ActivityActions)[keyof typeof ActivityActions]

/** Areas whose entries are the clinic's record (who changed money, visits, patients…). */
const CLINIC_RECORD_AREAS = [
  'patient',
  'doctor',
  'appointment',
  'visit',
  'work',
  'work-category',
  'payment',
  'settlement',
  'accounting',
]

/**
 * Actions kept forever by the retention job: the history of the clinic's own data. Only the
 * rest (sign-ins, backups, error-log triage, maintenance) is pruned after `LOG_RETENTION_DAYS`.
 */
export const KEPT_ACTIONS: readonly ActivityAction[] = Object.values(ActivityActions).filter(
  (action) => CLINIC_RECORD_AREAS.includes(action.split('.')[0]!),
)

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
  /** Several events in one write (optional: a logger without it gets one `record` per event). */
  recordMany?: (events: ActivityEvent[]) => Promise<void>
}

/** Records `events` in one write when the logger can, else one by one (same rows either way). */
export async function recordAll(
  activity: ActivityLogger | undefined,
  events: ActivityEvent[],
): Promise<void> {
  if (!activity || events.length === 0) return
  if (activity.recordMany) {
    await activity.recordMany(events)
    return
  }
  for (const event of events) await activity.record(event)
}
