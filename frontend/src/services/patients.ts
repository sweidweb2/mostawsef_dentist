import { apiRequest } from './api'
import type { AppointmentStatus, BloodType } from './appointments'

/** Mirrors backend `modules/patients/patients.types.ts`. Dates are wall-clock `YYYY-MM-DD`. */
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

export type PatientListItem = Patient & {
  visitsCount: number
  /** Latest COMPLETED appointment. */
  lastVisit: string | null
}

export type PatientVisitSummary = {
  total: number
  byStatus: Record<AppointmentStatus, number>
  firstVisit: string | null
  lastVisit: string | null
  /** Earliest PENDING appointment. */
  nextVisit: string | null
}

export type PatientDetails = Patient & { visits: PatientVisitSummary }

export type PatientVisit = {
  id: string
  date: string
  startTime: string
  endTime: string
  status: AppointmentStatus
  notes: string | null
  doctor: { id: string; name: string }
}

type Page<T> = { data: T[]; meta: { page: number; limit: number; total: number } }
export type PatientsPage = Page<PatientListItem>
export type PatientVisitsPage = Page<PatientVisit>

export type PatientSort = 'name' | 'fileNumber' | 'newest' | 'oldest'

/** Lookup fields are AND-ed; names match word by word, phone partially, DOB exactly. */
export type ListPatientsParams = {
  page: number
  limit: number
  fullName?: string
  motherName?: string
  phone?: string
  /** `YYYY-MM-DD` */
  dateOfBirth?: string
  sort?: PatientSort
}

export type ListPatientVisitsParams = {
  page: number
  limit: number
  status?: AppointmentStatus
  doctorId?: string
  sort?: 'newest' | 'oldest'
}

const BASE = '/patients'

/** Query string from the defined params only. */
function toQuery(params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  return query.toString()
}

export function listPatients(params: ListPatientsParams, signal?: AbortSignal) {
  return apiRequest<PatientsPage>(`${BASE}?${toQuery(params)}`, { signal })
}

export function getPatient(id: string, signal?: AbortSignal) {
  return apiRequest<PatientDetails>(`${BASE}/${encodeURIComponent(id)}`, { signal })
}

export function listPatientVisits(
  id: string,
  params: ListPatientVisitsParams,
  signal?: AbortSignal,
) {
  return apiRequest<PatientVisitsPage>(
    `${BASE}/${encodeURIComponent(id)}/appointments?${toQuery(params)}`,
    { signal },
  )
}
