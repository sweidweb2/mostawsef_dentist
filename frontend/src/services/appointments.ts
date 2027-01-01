import type { AppointmentStatus } from '@shared/appointment-status'
import type { Appointment, DoctorOption, PatientOption } from '@shared/appointments'
import type { PatientInput } from '@shared/patients'

import { apiRequest } from './api'
import { withId } from './url'

export type { AppointmentStatus } from '@shared/appointment-status'
export type { Appointment, BloodType, DoctorOption, PatientOption } from '@shared/appointments'

/** A patient filled in from the appointment form (created together with the appointment). */
export type NewPatientInput = PatientInput

/** Give either an existing `patientId` or a `newPatient` — exactly one. */
export type CreateAppointmentInput = {
  date: string
  startTime: string
  endTime: string
  patientId?: string
  newPatient?: NewPatientInput
  doctorId: string
  status?: AppointmentStatus
  notes?: string | null
}

export type UpdateAppointmentInput = Partial<Omit<CreateAppointmentInput, 'newPatient'>>

const BASE = '/appointments'

/** Appointments with `from <= date < to` (the visible calendar range). */
/** The appointments of `[from, to)`; with `doctorId`, only that doctor's. */
export async function listAppointments(
  { from, to, doctorId }: { from: string; to: string; doctorId?: string },
  signal?: AbortSignal,
): Promise<Appointment[]> {
  const query = new URLSearchParams({ from, to, ...(doctorId ? { doctorId } : {}) }).toString()
  const { data } = await apiRequest<{ data: Appointment[] }>(`${BASE}?${query}`, { signal })
  return data
}

export function createAppointment(input: CreateAppointmentInput): Promise<Appointment> {
  return apiRequest<Appointment>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

export function updateAppointment(id: string, input: UpdateAppointmentInput): Promise<Appointment> {
  return apiRequest<Appointment>(withId(BASE, id), {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function deleteAppointment(id: string): Promise<void> {
  return apiRequest<void>(withId(BASE, id), { method: 'DELETE' })
}

export async function searchPatientOptions(
  search: string,
  signal?: AbortSignal,
): Promise<PatientOption[]> {
  const query = new URLSearchParams({ search }).toString()
  const { data } = await apiRequest<{ data: PatientOption[] }>(
    `${BASE}/lookups/patients?${query}`,
    { signal },
  )
  return data
}

export async function listDoctorOptions(signal?: AbortSignal): Promise<DoctorOption[]> {
  const { data } = await apiRequest<{ data: DoctorOption[] }>(`${BASE}/lookups/doctors`, {
    signal,
  })
  return data
}
