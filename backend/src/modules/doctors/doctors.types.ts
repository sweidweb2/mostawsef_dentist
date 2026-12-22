import type { AppointmentStatus } from '../appointments/appointments.status.js'

export type {
  Doctor,
  DoctorMonthStats,
  DoctorsMonthStats,
  DoctorsPage,
  DoctorInput as DoctorWrite,
} from '../../../../shared/src/doctors.js'

/** One `(doctor, day, status)` bucket from the database. */
export type AppointmentCountRow = {
  doctorId: string
  /** `YYYY-MM-DD` */
  date: string
  status: AppointmentStatus
  count: number
}
