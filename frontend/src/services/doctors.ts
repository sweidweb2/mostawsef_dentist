import type { Doctor, DoctorInput, DoctorsMonthStats, DoctorsPage } from '@shared/doctors'

import { apiRequest } from './api'

export type {
  Doctor,
  DoctorInput,
  DoctorMonthStats,
  DoctorsMonthStats,
  DoctorsPage,
} from '@shared/doctors'

const BASE = '/doctors'

/** The API caps a page at 100 — far more doctors than one clinic has. */
export const DOCTORS_PAGE_LIMIT = 100

export function listDoctors(
  page = 1,
  limit = DOCTORS_PAGE_LIMIT,
  signal?: AbortSignal,
): Promise<DoctorsPage> {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) }).toString()
  return apiRequest<DoctorsPage>(`${BASE}?${query}`, { signal })
}

export function createDoctor(input: DoctorInput): Promise<Doctor> {
  return apiRequest<Doctor>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

export function updateDoctor(id: string, input: Partial<DoctorInput>): Promise<Doctor> {
  return apiRequest<Doctor>(`${BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function deleteDoctor(id: string): Promise<void> {
  return apiRequest<void>(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/** Appointment counts per doctor / day / status for one calendar month (`YYYY-MM`). */
export function getDoctorsMonthStats(
  month: string,
  signal?: AbortSignal,
): Promise<DoctorsMonthStats> {
  const query = new URLSearchParams({ month }).toString()
  return apiRequest<DoctorsMonthStats>(`${BASE}/stats?${query}`, { signal })
}
