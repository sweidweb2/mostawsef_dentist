import {
  type AppointmentCountRow,
  daysInMonth as daysOf,
  type DoctorMonthStats,
  emptyStatusCounts,
  shiftMonth,
} from './doctors.types.js'

/** `YYYY-MM` → first day of the month, first day of the next one, and its length. */
export function monthRange(month: string): { from: string; to: string; daysInMonth: number } {
  return { from: `${month}-01`, to: `${shiftMonth(month, 1)}-01`, daysInMonth: daysOf(month) }
}

/** Folds `(doctor, day, status)` buckets into one zero-filled series per status per doctor. */
export function buildMonthStats(
  rows: readonly AppointmentCountRow[],
  daysInMonth: number,
): DoctorMonthStats[] {
  const byDoctor = new Map<string, DoctorMonthStats>()
  for (const row of rows) {
    let stats = byDoctor.get(row.doctorId)
    if (!stats) {
      stats = { doctorId: row.doctorId, counts: emptyStatusCounts(daysInMonth) }
      byDoctor.set(row.doctorId, stats)
    }
    const dayIndex = Number(row.date.slice(8, 10)) - 1
    stats.counts[row.status][dayIndex] += row.count
  }
  return [...byDoctor.values()]
}
