import type { Prisma } from '../../generated/prisma/client.js'

/**
 * Whether the doctor exists and is active, holding a share lock on their row until the
 * transaction ends. A deactivation (which locks the row for update) waits for the write that
 * holds it, then sees what it wrote; a write that comes second waits, then sees them inactive.
 * Used by every write that gives a doctor a new appointment or treatment.
 */
export async function lockActiveDoctor(
  tx: Prisma.TransactionClient,
  doctorId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ isActive: boolean }[]>`
    SELECT "isActive" FROM "doctors" WHERE "id" = ${doctorId} FOR SHARE`
  return rows[0]?.isActive === true
}
