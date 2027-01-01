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

/** One work category the doctor did in the month. */
export type DoctorWorkCategoryStat = {
  workCategoryId: string
  name: string
  /** Sum of the items' quantities (e.g. teeth filled). */
  quantity: number
  /** Works that include the category (a category is on a work at most once). */
  works: number
}

/**
 * A doctor's work items of one month, per category — by the day each item was done (an item added
 * to an older work counts in the month it was done, not the month the work was opened).
 */
export type DoctorWorkStats = {
  doctorId: string
  /** `YYYY-MM` */
  month: string
  /** Only categories used in the month; most done first. */
  data: DoctorWorkCategoryStat[]
}
