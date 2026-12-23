/**
 * Appointment status on the calendar. The rules themselves are the shared contract
 * (`shared/src/appointment-status.ts`) — the server applies the same ones, so optimistic updates
 * show the status it will store before it answers.
 */
import type { AppointmentStatus } from '@shared/appointment-status'

export {
  allowedStatuses,
  type AppointmentSlot,
  emptyStatusCounts,
  FUTURE_STATUSES,
  isPastSlot,
  mergeSlot,
  PAST_STATUSES,
  resolveStatus,
  type StatusCounts,
  statusForSlot,
  toDateKey,
  toTimeKey,
} from '@shared/appointment-status'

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
