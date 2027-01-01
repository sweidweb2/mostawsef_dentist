import type { AppointmentStatus } from './appointment-status.js'
import type { BloodType } from './appointments.js'
import type { Page } from './page.js'

export const PATIENT_SORTS = ['name', 'fileNumber', 'newest', 'oldest'] as const
export type PatientSort = (typeof PATIENT_SORTS)[number]

/** Patients table filter: active ones (the default), inactive ones, or both. */
export const PATIENT_STATUSES = ['active', 'inactive', 'all'] as const
export type PatientStatus = (typeof PATIENT_STATUSES)[number]

/** API shape of a patient. `dateOfBirth` is a wall-clock `YYYY-MM-DD`. */
export type Patient = {
  id: string
  fullName: string
  fileNumber: string | null
  phone: string | null
  motherName: string | null
  dateOfBirth: string | null
  bloodType: BloodType | null
  /**
   * Inactive: kept with their history, but left out of lookups (the patients table by default,
   * the appointment form's patient search) and can't be given new appointments.
   */
  isActive: boolean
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
  /** COMPLETED appointments (the visits that took place), like `lastVisit`. */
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

/**
 * A patient's own fields as written (from the appointment form, or corrected on the details
 * page). The file number is optional and, when given, unique whatever its letter case; the birth
 * date is today at latest.
 */
export type PatientInput = Pick<
  Patient,
  'fullName' | 'fileNumber' | 'phone' | 'motherName' | 'dateOfBirth' | 'bloodType'
>

/** `PATCH /patients/:id`: any of the fields (blank optional text clears it), or the active flag. */
export type PatientUpdate = Partial<PatientInput> & { isActive?: boolean }
