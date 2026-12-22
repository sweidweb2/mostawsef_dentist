import type { AppointmentStatus } from './appointments.status.js'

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
  patient: { id: string; fullName: string; fileNumber: string }
  doctor: { id: string; name: string }
  createdAt: string
  updatedAt: string
}

/** Picker options for the appointment form. */
export type PatientOption = {
  id: string
  fullName: string
  fileNumber: string
  phone: string | null
}
export type DoctorOption = { id: string; name: string }

/** Columns written by create/update (status already resolved by the service). */
export type AppointmentWrite = {
  date: string
  startTime: string
  endTime: string
  patientId: string
  doctorId: string
  status: AppointmentStatus
  notes: string | null
}
