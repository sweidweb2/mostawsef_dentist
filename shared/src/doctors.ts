import type { StatusCounts } from './appointment-status.js'
import type { Page } from './page.js'

export type Doctor = {
  id: string
  name: string
  phone: string | null
  /** Inactive: kept with its history, but not offered for new appointments or works. */
  isActive: boolean
  createdAt: string
  updatedAt: string
}

/** Fields written by create/update. */
export type DoctorInput = { name: string; phone: string | null; isActive?: boolean }

export type DoctorsPage = Page<Doctor>

/** Appointments per day of the month, one array per status (index 0 = day 1). */
export type DoctorMonthStats = {
  doctorId: string
  counts: StatusCounts
}

export type DoctorsMonthStats = {
  /** `YYYY-MM` */
  month: string
  daysInMonth: number
  /** Every doctor that has at least one appointment in the month. */
  data: DoctorMonthStats[]
}
