import type {
  Doctor,
  DoctorInput,
  DoctorsMonthStats,
  DoctorsPage,
  DoctorWorkStats,
} from '@shared/doctors'

import { apiRequest } from './api'
import { fetchAllPages } from './pages'
import { toQueryString, withId } from './url'

export type {
  Doctor,
  DoctorInput,
  DoctorMonthStats,
  DoctorsMonthStats,
  DoctorsPage,
  DoctorWorkCategoryStat,
  DoctorWorkStats,
} from '@shared/doctors'

const BASE = '/doctors'

/** The API's largest page. */
export const DOCTORS_PAGE_LIMIT = 100

export function listDoctors(
  page = 1,
  limit = DOCTORS_PAGE_LIMIT,
  signal?: AbortSignal,
): Promise<DoctorsPage> {
  const query = toQueryString({ page, limit })
  return apiRequest<DoctorsPage>(`${BASE}?${query}`, { signal })
}

/** Every doctor, every page (sorted by name, like each page). */
export function listAllDoctors(signal?: AbortSignal): Promise<Doctor[]> {
  return fetchAllPages((page) => listDoctors(page, DOCTORS_PAGE_LIMIT, signal))
}

export function createDoctor(input: DoctorInput): Promise<Doctor> {
  return apiRequest<Doctor>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

/**
 * `deleteUpcoming` (with `isActive: false`): also delete the doctor's appointments that haven't
 * started. Without it the server refuses to deactivate a doctor who has some (409
 * DOCTOR_HAS_UPCOMING).
 */
export function updateDoctor(
  id: string,
  input: Partial<DoctorInput> & { deleteUpcoming?: boolean },
): Promise<Doctor> {
  return apiRequest<Doctor>(withId(BASE, id), {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

/** How many of the doctor's appointments haven't started yet (deactivating deletes them). */
export async function getDoctorUpcoming(id: string): Promise<number> {
  const { count } = await apiRequest<{ count: number }>(`${withId(BASE, id)}/upcoming`)
  return count
}

export function deleteDoctor(id: string): Promise<void> {
  return apiRequest<void>(withId(BASE, id), { method: 'DELETE' })
}

/** Appointment counts per doctor / day / status for one calendar month (`YYYY-MM`). */
export function getDoctorsMonthStats(
  month: string,
  signal?: AbortSignal,
): Promise<DoctorsMonthStats> {
  const query = new URLSearchParams({ month }).toString()
  return apiRequest<DoctorsMonthStats>(`${BASE}/stats?${query}`, { signal })
}

/** One doctor's works of a calendar month (`YYYY-MM`), per work category. */
export function getDoctorWorkStats(
  id: string,
  month: string,
  signal?: AbortSignal,
): Promise<DoctorWorkStats> {
  const query = new URLSearchParams({ month }).toString()
  return apiRequest<DoctorWorkStats>(`${withId(BASE, id)}/work-stats?${query}`, { signal })
}
