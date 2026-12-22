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

/** A row of the patients table: the patient plus a short visit summary. */
export type PatientListItem = Patient & {
  /** All appointments, any status. */
  visitsCount: number
  /** `YYYY-MM-DD` of the latest COMPLETED appointment, null when none. */
  lastVisit: string | null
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

export type PatientDetails = Patient & { visits: PatientVisitSummary }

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
