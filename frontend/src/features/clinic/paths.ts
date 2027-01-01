import type { PatientOption } from '@/services/appointments'

/** Base path of the public clinic area (no sign-in — see `ClinicLayout`). */
export const CLINIC_HOME = '/clinic'

/** Clinic pages (bottom navigation). `CLINIC_HOME` opens the first one. */
export const CLINIC_PATHS = {
  appointments: `${CLINIC_HOME}/appointments`,
  patients: `${CLINIC_HOME}/patients`,
  accounting: `${CLINIC_HOME}/accounting`,
  analytics: `${CLINIC_HOME}/analytics`,
  settings: `${CLINIC_HOME}/settings`,
} as const

/** Accounting details of one day (`YYYY-MM-DD`) or month (`YYYY-MM`). */
export const accountingPeriodPath = (period: string) =>
  `${CLINIC_PATHS.accounting}/${encodeURIComponent(period)}`

/** One doctor's appointments calendar (the appointments page lists the doctors). */
export const doctorCalendarPath = (doctorId: string) =>
  `${CLINIC_PATHS.appointments}/${encodeURIComponent(doctorId)}`

/** Details page of one patient. */
export const patientPath = (id: string) => `${CLINIC_PATHS.patients}/${encodeURIComponent(id)}`

/** One work, opened in its patient's Works tab (works live on the patient page). */
export const patientWorkPath = (patientId: string, workId: string) =>
  `${patientPath(patientId)}?${new URLSearchParams({ tab: 'works', work: workId }).toString()}`

/** Router state that opens the calendar's new-appointment dialog with this patient chosen. */
export type ScheduleForState = { scheduleFor: PatientOption }

/** The patient to schedule from the calendar's router state, if any. */
export function scheduleForOf(state: unknown): PatientOption | null {
  if (!state || typeof state !== 'object' || !('scheduleFor' in state)) return null
  return (state as ScheduleForState).scheduleFor ?? null
}
