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

/** A work item of the doctor as the month's work stats read it (see `buildWorkStats`). */
export type DoctorWorkItemRow = {
  workCategory: { id: string; name: string }
  quantity: number
  /** `YYYY-MM-DD` the item was added. */
  addedOn: string
  /** `YYYY-MM-DD` each of its teeth was added. */
  teeth: string[]
}

/** One `(doctor, day, status)` bucket from the database. */
export type AppointmentCountRow = {
  doctorId: string
  /** `YYYY-MM-DD` */
  date: string
  status: AppointmentStatus
  count: number
}
