import type { AppointmentStatus } from '@shared/appointment-status'
import type { PatientDetails, PatientSort, PatientsPage, PatientVisitsPage } from '@shared/patients'

import { apiRequest } from './api'
import { toQueryString, withId } from './url'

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

export function listPatients(params: ListPatientsParams, signal?: AbortSignal) {
  return apiRequest<PatientsPage>(`${BASE}?${toQueryString(params)}`, { signal })
}

export function getPatient(id: string, signal?: AbortSignal) {
  return apiRequest<PatientDetails>(withId(BASE, id), { signal })
}

export function listPatientVisits(
  id: string,
  params: ListPatientVisitsParams,
  signal?: AbortSignal,
) {
  return apiRequest<PatientVisitsPage>(
    `${withId(BASE, id)}/appointments?${toQueryString(params)}`,
    { signal },
  )
}
