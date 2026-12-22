import type { AppointmentStatus } from '@shared/appointment-status'
import type { PatientDetails, PatientSort, PatientsPage, PatientVisitsPage } from '@shared/patients'

import { apiRequest } from './api'

export type {
  Patient,
  PatientBalance,
  PatientDetails,
  PatientListItem,
  PatientSort,
  PatientsPage,
  PatientVisit,
  PatientVisitsPage,
  PatientVisitSummary,
} from '@shared/patients'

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
