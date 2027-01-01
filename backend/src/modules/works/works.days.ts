import type { Prisma } from '../../generated/prisma/client.js'

/**
 * The day of what a work says was done in an appointment. A leaf file (no module imports) so the
 * appointments, doctors and visits repositories can use it inside their own transactions without
 * an import cycle through the modules' `index.ts`.
 */

export type MoveWorkDaysOptions = {
  /** Only this work of the appointment (an unlink); all of its works otherwise. */
  workId?: string
  /**
   * Other appointments that are going away in the same write (a doctor's deactivation deletes
   * several): a link to one of them on the old day doesn't hold a work's items back.
   */
  ignoreAppointmentIds?: readonly string[]
}

/**
 * Moves the items and teeth of the appointment's works that are dated `from` (`YYYY-MM-DD`, the
 * appointment's day) to `to`; other days of the works are left as they are.
 *
 * - A work created in the appointment always moves: its opening items were done there, and the
 *   work opens on the appointment's date (its timeline reads it from there).
 * - A work only linked to it keeps its items when it is also linked to another appointment on the
 *   old day (they may have been done there).
 *
 * Call it with the appointment's row locked (and before its links are deleted). The works' rows are
 * locked here, after the appointment's — the order a link takes them — so a parallel item edit or
 * payment waits.
 */
export async function moveWorkDaysTx(
  tx: Prisma.TransactionClient,
  appointmentId: string,
  from: string,
  to: string,
  options: MoveWorkDaysOptions = {},
): Promise<void> {
  if (from === to) return
  const workId = options.workId ?? null
  const ignored = [appointmentId, ...(options.ignoreAppointmentIds ?? [])]
  const works = await tx.$queryRaw<{ id: string }[]>`
    SELECT w."id" FROM "works" w
    JOIN "visits" v ON v."workId" = w."id" AND v."appointmentId" = ${appointmentId}
    WHERE (${workId}::text IS NULL OR w."id" = ${workId}::text)
      AND (
        v."createdHere"
        OR NOT EXISTS (
          SELECT 1 FROM "visits" o JOIN "appointments" a ON a."id" = o."appointmentId"
          WHERE o."workId" = w."id" AND o."appointmentId" <> ALL(${ignored}::text[])
            AND a."date" = ${from}::date
        )
      )
    ORDER BY w."id"
    FOR UPDATE OF w`
  if (works.length === 0) return
  const ids = works.map((work) => work.id)
  await tx.$executeRaw`
    UPDATE "work_item_teeth" t SET "addedOn" = ${to}::date
    FROM "work_items" i
    WHERE t."workItemId" = i."id" AND i."workId" = ANY(${ids}::text[])
      AND t."addedOn" = ${from}::date`
  await tx.$executeRaw`
    UPDATE "work_items" SET "addedOn" = ${to}::date
    WHERE "workId" = ANY(${ids}::text[]) AND "addedOn" = ${from}::date`
}
