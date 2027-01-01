import type { Prisma } from '../../generated/prisma/client.js'

/**
 * Share-locks the patient's row until the transaction ends and answers whether they are active
 * (false when there is no such patient). A write that gives the patient something new (a work, an
 * appointment) takes it, and a deactivation takes the row's update lock: the two queue up, so the
 * deactivation's "no upcoming appointments" check and a new write can't cross.
 */
export async function lockActivePatient(
  tx: Prisma.TransactionClient,
  patientId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ isActive: boolean }[]>`
    SELECT "isActive" FROM "patients" WHERE "id" = ${patientId} FOR SHARE`
  return rows[0]?.isActive === true
}
