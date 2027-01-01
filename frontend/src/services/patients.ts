import type { AppointmentStatus } from '@shared/appointment-status'
import type {
  Patient,
  PatientDetails,
  PatientSort,
  PatientsPage,
  PatientStatus,
  PatientUpdate,
  PatientVisitsPage,
} from '@shared/patients'

import { apiRequest } from './api'
import { toQueryString, withId } from './url'

export type {
  Patient,
  PatientBalance,
  PatientDetails,
  PatientInput,
  PatientListItem,
  PatientSort,
  PatientsPage,
  PatientStatus,
  PatientUpdate,
  PatientVisit,
  PatientVisitsPage,
  PatientVisitSummary,
} from '@shared/patients'

/**
 * Lookup fields are AND-ed; names match word by word, phone partially, DOB exactly. Only active
 * patients unless `status` says otherwise.
 */
export type ListPatientsParams = {
  page: number
  limit: number
  fullName?: string
  motherName?: string
  phone?: string
  /** `YYYY-MM-DD` */
  dateOfBirth?: string
  sort?: PatientSort
  status?: PatientStatus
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

/** Corrects a patient's own fields or (de)activates them; answers with the saved patient. */
export function updatePatient(id: string, input: PatientUpdate): Promise<Patient> {
  return apiRequest<Patient>(withId(BASE, id), { method: 'PATCH', body: JSON.stringify(input) })
}

/** Deletes the patient for good, with their works, payments and appointments. */
export function deletePatient(id: string): Promise<void> {
  return apiRequest<void>(withId(BASE, id), { method: 'DELETE' })
}
