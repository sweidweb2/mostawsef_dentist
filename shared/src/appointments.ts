import type { AppointmentStatus } from './appointment-status.js'

export const BLOOD_TYPES = [
  'A_POSITIVE',
  'A_NEGATIVE',
  'B_POSITIVE',
  'B_NEGATIVE',
  'AB_POSITIVE',
  'AB_NEGATIVE',
  'O_POSITIVE',
  'O_NEGATIVE',
] as const
export type BloodType = (typeof BLOOD_TYPES)[number]

/** API shape of an appointment: wall-clock `date` (`YYYY-MM-DD`) and times (`HH:MM`). */
export type Appointment = {
  id: string
  date: string
  startTime: string
  endTime: string
  status: AppointmentStatus
  notes: string | null
  patientId: string
  doctorId: string
  patient: { id: string; fullName: string; fileNumber: string | null }
  doctor: { id: string; name: string }
  createdAt: string
  updatedAt: string
}

/** Picker options for the appointment form. */
export type PatientOption = {
  id: string
  fullName: string
  fileNumber: string | null
  phone: string | null
}
export type DoctorOption = { id: string; name: string }
