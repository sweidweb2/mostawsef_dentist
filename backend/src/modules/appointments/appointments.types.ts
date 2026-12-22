import type { AppointmentStatus } from './appointments.status.js'

export type {
  Appointment,
  DoctorOption,
  PatientOption,
} from '../../../../shared/src/appointments.js'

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
