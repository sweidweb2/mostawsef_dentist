import type { AppointmentStatus } from '../../../../shared/src/appointment-status.js'

export { emptyStatusCounts, localClock } from '../../../../shared/src/appointment-status.js'
export { daysInMonth, shiftMonth } from '../../../../shared/src/dates.js'
export type {
  Doctor,
  DoctorMonthStats,
  DoctorsMonthStats,
  DoctorsPage,
  DoctorWorkCategoryStat,
  DoctorWorkStats,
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
