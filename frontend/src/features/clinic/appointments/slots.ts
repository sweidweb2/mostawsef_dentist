import { toDateKey, toTimeKey } from './status'

/** A slot the API accepts: start and end on the same day. */
export function slotOf(start: Date, end: Date) {
  return { date: toDateKey(start), startTime: toTimeKey(start), endTime: toTimeKey(end) }
}

export const sameDay = (start: Date, end: Date) => toDateKey(start) === toDateKey(end)

/**
 * Next round half hour from now, for the "New appointment" button. It must start today and end
 * before midnight; late in the evening the first slot of tomorrow morning is proposed instead
 * (never one that has already passed).
 */
export function nextHalfHourSlot(now = new Date()) {
  const start = new Date(now)
  start.setSeconds(0, 0)
  start.setMinutes(start.getMinutes() < 30 ? 30 : 60)
  const end = new Date(start.getTime() + 30 * 60_000)
  if (sameDay(now, start) && sameDay(start, end)) return slotOf(start, end)
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return { date: toDateKey(tomorrow), startTime: '09:00', endTime: '09:30' }
}
