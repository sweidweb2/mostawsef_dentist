/** Prisma error codes the repositories turn into domain results. */
export const PrismaErrorCodes = {
  /** Unique constraint failed. */
  UNIQUE: 'P2002',
  /** Foreign key constraint failed (row still referenced). */
  FOREIGN_KEY: 'P2003',
  /** Record to update/delete not found. */
  NOT_FOUND: 'P2025',
  /** Transaction failed on a write conflict / serialization error. */
  SERIALIZATION: 'P2034',
} as const

export type PrismaErrorCode = (typeof PrismaErrorCodes)[keyof typeof PrismaErrorCodes]

/** True when `error` is a Prisma known-request error with this code. */
export function hasPrismaCode(error: unknown, code: PrismaErrorCode): boolean {
  return (error as { code?: unknown } | null)?.code === code
}
