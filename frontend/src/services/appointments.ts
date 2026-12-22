import { apiRequest } from './api'

/** Mirrors backend `modules/appointments/appointments.status.ts`. */
export type AppointmentStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'MISSED'

/** Wall-clock appointment: `date` = `YYYY-MM-DD`, times = `HH:MM` (clinic local time). */
export type Appointment = {
  id: string
  date: string
  startTime: string
  endTime: string
  status: AppointmentStatus
  notes: string | null
  patientId: string
  doctorId: string
  patient: { id: string; fullName: string; fileNumber: string }
  doctor: { id: string; name: string }
  createdAt: string
  updatedAt: string
}

export type PatientOption = {
  id: string
  fullName: string
  fileNumber: string
  phone: string | null
}
export type DoctorOption = { id: string; name: string }

export type BloodType =
  | 'A_POSITIVE'
  | 'A_NEGATIVE'
  | 'B_POSITIVE'
  | 'B_NEGATIVE'
  | 'AB_POSITIVE'
  | 'AB_NEGATIVE'
  | 'O_POSITIVE'
  | 'O_NEGATIVE'

/** A patient filled in from the appointment form (created together with the appointment). */
export type NewPatientInput = {
  fullName: string
  fileNumber: string
  phone: string | null
  motherName: string | null
  dateOfBirth: string | null
  bloodType: BloodType | null
}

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
export async function listAppointments(
  range: { from: string; to: string },
  signal?: AbortSignal,
): Promise<Appointment[]> {
  const query = new URLSearchParams(range).toString()
  const { data } = await apiRequest<{ data: Appointment[] }>(`${BASE}?${query}`, { signal })
  return data
}

export function createAppointment(input: CreateAppointmentInput): Promise<Appointment> {
  return apiRequest<Appointment>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

export function updateAppointment(id: string, input: UpdateAppointmentInput): Promise<Appointment> {
  return apiRequest<Appointment>(`${BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function deleteAppointment(id: string): Promise<void> {
  return apiRequest<void>(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' })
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

export async function listDoctorOptions(): Promise<DoctorOption[]> {
  const { data } = await apiRequest<{ data: DoctorOption[] }>(`${BASE}/lookups/doctors`)
  return data
}
