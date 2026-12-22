/** Appointment statuses counted by the monthly stats (mirrors the Prisma `AppointmentStatus` enum). */
export const STATS_STATUSES = ['PENDING', 'COMPLETED', 'CANCELLED', 'MISSED'] as const
export type StatsStatus = (typeof STATS_STATUSES)[number]

export type Doctor = {
  id: string
  name: string
  phone: string | null
  createdAt: string
  updatedAt: string
}

/** Columns written by create/update. */
export type DoctorWrite = { name: string; phone: string | null }

/** One `(doctor, day, status)` bucket from the database. */
export type AppointmentCountRow = {
  doctorId: string
  /** `YYYY-MM-DD` */
  date: string
  status: StatsStatus
  count: number
}

/** Appointments per day of the month, one array per status (index 0 = day 1). */
export type DoctorMonthStats = {
  doctorId: string
  counts: Record<StatsStatus, number[]>
}

export type DoctorsMonthStats = {
  /** `YYYY-MM` */
  month: string
  daysInMonth: number
  /** Every doctor that has at least one appointment in the month. */
  data: DoctorMonthStats[]
}

export type DoctorsPage = {
  data: Doctor[]
  meta: { page: number; limit: number; total: number }
}
