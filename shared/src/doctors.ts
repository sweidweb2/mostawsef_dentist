import type { AppointmentStatus } from './appointment-status.js'
import type { Page } from './page.js'

export type Doctor = {
  id: string
  name: string
  phone: string | null
  createdAt: string
  updatedAt: string
}

/** Fields written by create/update. */
export type DoctorInput = { name: string; phone: string | null }

export type DoctorsPage = Page<Doctor>

/** Appointments per day of the month, one array per status (index 0 = day 1). */
export type DoctorMonthStats = {
  doctorId: string
  counts: Record<AppointmentStatus, number[]>
}

export type DoctorsMonthStats = {
  /** `YYYY-MM` */
  month: string
  daysInMonth: number
  /** Every doctor that has at least one appointment in the month. */
  data: DoctorMonthStats[]
}
