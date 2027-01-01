import {
  type AppointmentCountRow,
  daysInMonth as daysOf,
  type DoctorMonthStats,
  type DoctorWorkCategoryStat,
  type DoctorWorkItemRow,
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

/**
 * How much of an item was done in `from <= day < to`; null when nothing of it was. An item without
 * teeth is done on its own day. An item with teeth spreads its quantity over its teeth's days (a
 * tooth added later counts on that day, never before the item's), rounded on the running count so
 * an item's months always add up to its quantity: 2 teeth in March and 3 in April, quantity 5 →
 * 2 and 3.
 */
export function itemDoneIn(item: DoctorWorkItemRow, from: string, to: string): number | null {
  if (item.teeth.length === 0) {
    return item.addedOn >= from && item.addedOn < to ? item.quantity : null
  }
  const days = item.teeth.map((day) => (day < item.addedOn ? item.addedOn : day))
  const before = days.filter((day) => day < from).length
  const through = days.filter((day) => day < to).length
  if (through === before) return null
  const share = (teeth: number) => Math.round((item.quantity * teeth) / days.length)
  return share(through) - share(before)
}

/**
 * A doctor's work items of `[from, to)` per category, by the day each part was done (`itemDoneIn`):
 * the quantity done then, and how many works it was done on (a category is on a work at most once).
 * Most done first.
 */
export function buildWorkStats(
  items: readonly DoctorWorkItemRow[],
  from: string,
  to: string,
): DoctorWorkCategoryStat[] {
  const byCategory = new Map<string, DoctorWorkCategoryStat>()
  for (const item of items) {
    const done = itemDoneIn(item, from, to)
    if (done === null) continue
    const { id, name } = item.workCategory
    const stat = byCategory.get(id) ?? { workCategoryId: id, name, quantity: 0, works: 0 }
    stat.quantity += done
    stat.works += 1
    byCategory.set(id, stat)
  }
  return [...byCategory.values()].sort(
    (a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name),
  )
}
