/**
 * Appointment status rules — pure, no I/O. The backend applies them on every write; the frontend
 * applies the same ones for optimistic updates, so the calendar shows the status the server will
 * store before it answers.
 *
 * Times are the clinic's wall clock: `date` = `YYYY-MM-DD`, times = `HH:MM`, and "now" is the
 * machine's local time (the API runs on the clinic's own PC).
 */

export const APPOINTMENT_STATUSES = ['PENDING', 'COMPLETED', 'CANCELLED', 'MISSED'] as const
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number]

export type AppointmentSlot = { date: string; startTime: string; endTime: string }

/**
 * Statuses a user may pick for a slot: upcoming → pending/cancelled; under way (started, not yet
 * ended) → any, so a visit that finished early or a patient who never came can be recorded at
 * once; past → completed/missed/cancelled.
 */
export const FUTURE_STATUSES: readonly AppointmentStatus[] = ['PENDING', 'CANCELLED']
export const IN_PROGRESS_STATUSES: readonly AppointmentStatus[] = APPOINTMENT_STATUSES
export const PAST_STATUSES: readonly AppointmentStatus[] = ['COMPLETED', 'MISSED', 'CANCELLED']

const pad = (n: number) => String(n).padStart(2, '0')

/** Local `YYYY-MM-DD`. */
export const toDateKey = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Local `HH:MM`. */
export const toTimeKey = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

/** The local wall clock as `{ date: 'YYYY-MM-DD', time: 'HH:MM' }`. */
export function localClock(now: Date): { date: string; time: string } {
  return { date: toDateKey(now), time: toTimeKey(now) }
}

/** An appointment is past once its end time has been reached. */
export function isPastSlot(slot: AppointmentSlot, now: Date): boolean {
  const clock = localClock(now)
  if (slot.date !== clock.date) return slot.date < clock.date
  return slot.endTime <= clock.time
}

/** An appointment has started once its start time has been reached. */
export function hasStarted(slot: AppointmentSlot, now: Date): boolean {
  const clock = localClock(now)
  if (slot.date !== clock.date) return slot.date < clock.date
  return slot.startTime <= clock.time
}

export function allowedStatuses(slot: AppointmentSlot, now: Date): readonly AppointmentStatus[] {
  if (isPastSlot(slot, now)) return PAST_STATUSES
  return hasStarted(slot, now) ? IN_PROGRESS_STATUSES : FUTURE_STATUSES
}

/**
 * Status after a create or a move/resize (no explicit choice):
 * - future   → PENDING (a cancelled/missed visit moved forward is pending again)
 * - under way → stays COMPLETED / MISSED when it was already recorded, otherwise PENDING
 * - past     → stays MISSED / CANCELLED, otherwise COMPLETED
 */
export function statusForSlot(
  slot: AppointmentSlot,
  previous: AppointmentStatus | null,
  now: Date,
): AppointmentStatus {
  if (!isPastSlot(slot, now)) {
    const recorded = previous === 'COMPLETED' || previous === 'MISSED'
    return recorded && hasStarted(slot, now) ? previous : 'PENDING'
  }
  return previous === 'MISSED' || previous === 'CANCELLED' ? previous : 'COMPLETED'
}

/**
 * Final status of a create/update.
 * - An explicit choice wins when it fits the slot (else `null` = invalid; the caller rejects it).
 * - Otherwise a new or moved slot is recalculated (`statusForSlot`); an untouched slot keeps
 *   its status, except a pending visit whose time has passed, which becomes COMPLETED.
 */
export function resolveStatus(input: {
  slot: AppointmentSlot
  previous: AppointmentStatus | null
  requested?: AppointmentStatus
  slotChanged: boolean
  now: Date
}): AppointmentStatus | null {
  const { slot, previous, requested, slotChanged, now } = input
  if (requested) {
    return allowedStatuses(slot, now).includes(requested) ? requested : null
  }
  if (slotChanged || previous === null) return statusForSlot(slot, previous, now)
  return previous === 'PENDING' && isPastSlot(slot, now) ? 'COMPLETED' : previous
}

/** The slot after a partial change (absent fields keep their value), and whether it moved. */
export function mergeSlot(
  current: AppointmentSlot,
  patch: Partial<AppointmentSlot>,
): { slot: AppointmentSlot; slotChanged: boolean } {
  const slot = {
    date: patch.date ?? current.date,
    startTime: patch.startTime ?? current.startTime,
    endTime: patch.endTime ?? current.endTime,
  }
  const slotChanged =
    slot.date !== current.date ||
    slot.startTime !== current.startTime ||
    slot.endTime !== current.endTime
  return { slot, slotChanged }
}

/** Per-status counts per day of a month (index 0 = day 1). */
export type StatusCounts = Record<AppointmentStatus, number[]>

/** A zero series for every status. */
export function emptyStatusCounts(days: number): StatusCounts {
  return Object.fromEntries(
    APPOINTMENT_STATUSES.map((s) => [s, Array<number>(days).fill(0)]),
  ) as StatusCounts
}
