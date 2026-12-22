/**
 * Appointment status rules — mirror of backend `modules/appointments/appointments.status.ts`
 * (keep in sync). Used for optimistic updates, so the calendar shows the status the server will
 * store before it answers.
 */
import type { AppointmentStatus } from '@/services/appointments'

export type AppointmentSlot = { date: string; startTime: string; endTime: string }

export const FUTURE_STATUSES: readonly AppointmentStatus[] = ['PENDING', 'CANCELLED']
export const PAST_STATUSES: readonly AppointmentStatus[] = ['COMPLETED', 'MISSED', 'CANCELLED']

const pad = (n: number) => String(n).padStart(2, '0')

/** Local `YYYY-MM-DD`. */
export const toDateKey = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Local `HH:MM`. */
export const toTimeKey = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

/** Past once the end time has been reached (local wall clock). */
export function isPastSlot(slot: AppointmentSlot, now: Date): boolean {
  const today = toDateKey(now)
  if (slot.date !== today) return slot.date < today
  return slot.endTime <= toTimeKey(now)
}

export function allowedStatuses(slot: AppointmentSlot, now: Date): readonly AppointmentStatus[] {
  return isPastSlot(slot, now) ? PAST_STATUSES : FUTURE_STATUSES
}

/** After a create / move / resize: future → PENDING; past → COMPLETED unless MISSED / CANCELLED. */
export function statusForSlot(
  slot: AppointmentSlot,
  previous: AppointmentStatus | null,
  now: Date,
): AppointmentStatus {
  if (!isPastSlot(slot, now)) return 'PENDING'
  return previous === 'MISSED' || previous === 'CANCELLED' ? previous : 'COMPLETED'
}

/** Same contract as the backend: explicit choice if it fits (else null), otherwise recalculated. */
export function resolveStatus(input: {
  slot: AppointmentSlot
  previous: AppointmentStatus | null
  requested?: AppointmentStatus
  slotChanged: boolean
  now: Date
}): AppointmentStatus | null {
  const { slot, previous, requested, slotChanged, now } = input
  if (requested) return allowedStatuses(slot, now).includes(requested) ? requested : null
  if (slotChanged || previous === null) return statusForSlot(slot, previous, now)
  return previous === 'PENDING' && isPastSlot(slot, now) ? 'COMPLETED' : previous
}

/** Label + color per status (event color on the calendar, dot in the legend). */
export const STATUS_META: Record<AppointmentStatus, { label: string; color: string }> = {
  PENDING: { label: 'Pending', color: '#2563eb' },
  COMPLETED: { label: 'Completed', color: '#16a34a' },
  CANCELLED: { label: 'Cancelled', color: '#6b7280' },
  MISSED: { label: 'Missed', color: '#dc2626' },
}

export const STATUS_ORDER: readonly AppointmentStatus[] = [
  'PENDING',
  'COMPLETED',
  'MISSED',
  'CANCELLED',
]
