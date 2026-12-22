import type { AppointmentStatus } from './appointment-status.js'
import type { BloodType } from './appointments.js'
import type { Page } from './page.js'

export const PATIENT_SORTS = ['name', 'fileNumber', 'newest', 'oldest'] as const
export type PatientSort = (typeof PATIENT_SORTS)[number]

/** API shape of a patient. `dateOfBirth` is a wall-clock `YYYY-MM-DD`. */
export type Patient = {
  id: string
  fullName: string
  fileNumber: string
  phone: string | null
  motherName: string | null
  dateOfBirth: string | null
  bloodType: BloodType | null
  createdAt: string
  updatedAt: string
}

/**
 * Money state of a patient's works (USD). `due` = still owed by the patient over all works with
 * something left to pay; `refund` = owed back to the patient (works whose total was lowered
 * below what was paid). Both are positive amounts, 0 when nothing.
 */
export type PatientBalance = { due: number; refund: number }

/** A row of the patients table: the patient plus a short visit and balance summary. */
export type PatientListItem = Patient & {
  /** All appointments, any status. */
  visitsCount: number
  /** `YYYY-MM-DD` of the latest COMPLETED appointment, null when none. */
  lastVisit: string | null
  balance: PatientBalance
}

export type PatientsPage = Page<PatientListItem>

/** Visit counters for the details page. */
export type PatientVisitSummary = {
  total: number
  byStatus: Record<AppointmentStatus, number>
  /** `YYYY-MM-DD` of the first / latest COMPLETED visit. */
  firstVisit: string | null
  lastVisit: string | null
  /** `YYYY-MM-DD` of the earliest PENDING appointment. */
  nextVisit: string | null
}

export type PatientDetails = Patient & { visits: PatientVisitSummary; balance: PatientBalance }

/** One appointment in the patient's visits list (the patient itself is implied). */
export type PatientVisit = {
  id: string
  date: string
  startTime: string
  endTime: string
  status: AppointmentStatus
  notes: string | null
  doctor: { id: string; name: string }
}

export type PatientVisitsPage = Page<PatientVisit>
