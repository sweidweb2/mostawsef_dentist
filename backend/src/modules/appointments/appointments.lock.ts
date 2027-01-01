import type { Prisma } from '../../generated/prisma/client.js'
import type { AppointmentStatus } from './appointments.status.js'

/** The appointment's people, status and day, as read under its row lock. */
export type LockedAppointment = {
  patientId: string
  doctorId: string
  status: AppointmentStatus
  /** Wall-clock `YYYY-MM-DD`. */
  date: string
}

/**
 * Locks the appointment's row until the transaction ends and answers its people, status and day; null
 * when there is no such appointment. Every write that edits, deletes or links an appointment takes
 * this lock first, so parallel writes on the same appointment queue up.
 */
export async function lockAppointment(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<LockedAppointment | null> {
  const rows = await tx.$queryRaw<LockedAppointment[]>`
    SELECT "patientId", "doctorId", "status"::text AS "status",
      to_char("date", 'YYYY-MM-DD') AS "date"
    FROM "appointments" WHERE "id" = ${id} FOR UPDATE`
  return rows[0] ?? null
}
