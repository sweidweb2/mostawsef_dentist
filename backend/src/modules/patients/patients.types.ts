import type { BLOOD_TYPES } from '../appointments/appointments.schema.js'
import type { AppointmentStatus } from '../appointments/appointments.status.js'

export type BloodType = (typeof BLOOD_TYPES)[number]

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

export type PatientsPage = {
  data: PatientListItem[]
  meta: { page: number; limit: number; total: number }
}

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

export type PatientVisitsPage = {
  data: PatientVisit[]
  meta: { page: number; limit: number; total: number }
}
