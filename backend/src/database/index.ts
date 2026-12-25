/**
 * Database access surface.
 *
 * - Repositories import `prisma` from here only.
 * - Controllers/services must not import Prisma.
 * - Domain models are TBD — schema sections live in `prisma/schema.prisma`.
 */
export {
  centsOf,
  type DbMoney,
  fromDbDate,
  fromDbTime,
  toDbDate,
  toDbMoney,
  toDbTime,
} from './columns.js'
export { hasPrismaCode, type PrismaErrorCode, PrismaErrorCodes } from './errors.js'
export type { PrismaClient } from './prisma.js'
export { prisma } from './prisma.js'
export { between, containsText, pageArgs } from './queries.js'
