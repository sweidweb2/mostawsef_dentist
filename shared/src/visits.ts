import type { AppointmentStatus } from './appointment-status.js'
import type { Work, WorkInput } from './works.js'

/**
 * Visits: which works were done in which appointment (a plain link table). A work and the
 * appointment it is linked to always have the same patient and the same doctor.
 * An appointment creates at most one work of its own ("this visit's work"); more items go on that
 * work, and a second new work needs `separate: true` (a separate bill, asked for on purpose).
 * Payments are recorded on the work (`/works/:id/payments`), never with the link.
 */

/** Works can be added to an appointment that is still planned or took place. */
export const VISIT_STATUSES = ['PENDING', 'COMPLETED'] as const satisfies AppointmentStatus[]

/** Keeps an appointment's works list short enough to load in one request. */
export const MAX_VISITS_PER_APPOINTMENT = 20

/** Link an existing work of the patient and doctor, or create one (both are the appointment's). */
export type CreateVisitInput =
  | { workId: string; newWork?: never; separate?: never }
  | {
      workId?: never
      newWork: Omit<WorkInput, 'patientId' | 'doctorId'>
      /** A second work created in this appointment, on purpose (a separate bill). */
      separate?: boolean
    }

/** A work of the appointment, and whether it was created in it (not linked from before). */
export type AppointmentWork = Work & { createdHere: boolean }

/** The appointment's works, oldest first. */
export type AppointmentWorks = { appointmentId: string; works: AppointmentWork[] }

/** A link answers with the work as it is after the save. */
export type VisitResult = { work: AppointmentWork }

/**
 * Why a link can't be added to the appointment, or null when it can:
 * - `appointment-closed`: the appointment was cancelled or missed;
 * - `too-many`: it already has `MAX_VISITS_PER_APPOINTMENT` works.
 */
export type VisitRefusal = 'appointment-closed' | 'too-many'

export function visitRefusal(appointment: {
  status: AppointmentStatus
  visitCount: number
}): VisitRefusal | null {
  if (!(VISIT_STATUSES as readonly AppointmentStatus[]).includes(appointment.status)) {
    return 'appointment-closed'
  }
  return appointment.visitCount >= MAX_VISITS_PER_APPOINTMENT ? 'too-many' : null
}
