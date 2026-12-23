import type { AppointmentStatus } from './appointment-status.js'
import type { PaymentInput, Work, WorkInput } from './works.js'

/**
 * Visits: which works were done in which appointment (a plain link table). A work and the
 * appointment it is linked to always have the same patient and the same doctor.
 */

/** Works can be added to an appointment that is still planned or took place. */
export const VISIT_STATUSES = ['PENDING', 'COMPLETED'] as const satisfies AppointmentStatus[]

/** Keeps an appointment's works list short enough to load in one request. */
export const MAX_VISITS_PER_APPOINTMENT = 20

/** A payment taken in the same save (never a refund). */
export type VisitPaymentInput = Omit<PaymentInput, 'type'>

/** Link an existing work of the patient and doctor, or create one (both are the appointment's). */
export type CreateVisitInput =
  | { workId: string; newWork?: never; payment?: VisitPaymentInput | null }
  | {
      workId?: never
      newWork: Omit<WorkInput, 'patientId' | 'doctorId'>
      payment?: VisitPaymentInput | null
    }

/** The appointment's works, oldest first. */
export type AppointmentWorks = { appointmentId: string; works: Work[] }

/** A link answers with the work as it is after the save (its new totals when paid). */
export type VisitResult = { work: Work }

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
