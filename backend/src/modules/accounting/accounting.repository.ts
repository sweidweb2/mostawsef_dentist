import type { DoctorOption } from '../../../../shared/src/appointments.js'
import { type PaymentType, toCents } from '../../../../shared/src/works.js'
import { fromDbDate, pageArgs, prisma, toDbDate } from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { toPayment, toWork, workInclude } from '../works/index.js'
import type { AccountingWorkRow } from './accounting.types.js'

/** Sum of one payment type on one day, in whole cents. */
export type DaySum = { day: string; type: PaymentType; cents: number; count: number }

/** One work and its payments in the period (amounts in whole cents, for exact sums). */
export type WorkMoney = Omit<AccountingWorkRow, 'received' | 'refunded' | 'net' | 'count'>

export type AccountingReads = {
  /** Payments with `from <= paidAt < to` (of one doctor's works if given), per day and type. */
  sumByDay: (from: string, to: string, doctorId?: string) => Promise<DaySum[]>
  /** How many works (of one doctor if given) had a payment in the period. */
  countWorks: (from: string, to: string, doctorId?: string) => Promise<number>
  /** Works with a payment in the period (newest work first), each with only those payments. */
  findWorks: (
    from: string,
    to: string,
    page: number,
    limit: number,
    doctorId?: string,
  ) => Promise<WorkMoney[]>
  /** Doctors who had a work with a payment in the period, by name. */
  findDoctors: (from: string, to: string) => Promise<DoctorOption[]>
}

export type AccountingRepository = AccountingReads & {
  /**
   * Runs `read` on one read-only snapshot, so a report's totals, rows and doctors agree even when
   * a payment is saved while it is being built. The reads run one after another (one connection).
   */
  snapshot: <T>(read: (reads: AccountingReads) => Promise<T>) => Promise<T>
}

type Db = Prisma.TransactionClient

/** Allowed time for a report snapshot (it only reads one period). */
const SNAPSHOT_TIMEOUT_MS = 15_000

const cents = (value: { toNumber: () => number }) => toCents(value.toNumber())

const inRange = (from: string, to: string) => ({ gte: toDbDate(from), lt: toDbDate(to) })

/** The report reads on `db`: the client, or a snapshot transaction. */
function readsOn(db: Db): AccountingReads {
  return {
    async sumByDay(from, to, doctorId) {
      const rows = await db.payment.groupBy({
        by: ['paidAt', 'type'],
        where: { paidAt: inRange(from, to), ...(doctorId ? { work: { doctorId } } : {}) },
        _sum: { amount: true },
        _count: { _all: true },
      })
      return rows.map((row) => ({
        day: fromDbDate(row.paidAt),
        type: row.type,
        cents: row._sum.amount ? cents(row._sum.amount) : 0,
        count: row._count._all,
      }))
    },

    countWorks(from, to, doctorId) {
      return db.work.count({
        where: { doctorId, payments: { some: { paidAt: inRange(from, to) } } },
      })
    },

    findDoctors(from, to) {
      return db.doctor.findMany({
        where: { works: { some: { payments: { some: { paidAt: inRange(from, to) } } } } },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      })
    },

    async findWorks(from, to, page, limit, doctorId) {
      const paidAt = inRange(from, to)
      const include = {
        ...workInclude,
        payments: {
          where: { paidAt },
          orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        },
      } satisfies Prisma.WorkInclude
      const rows = await db.work.findMany({
        where: { doctorId, payments: { some: { paidAt } } },
        include,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs({ page, limit }),
      })
      return rows.map((row) => ({
        work: toWork(row),
        payments: row.payments.map(toPayment),
      }))
    },
  }
}

export function createAccountingRepository(): AccountingRepository {
  return {
    ...readsOn(prisma),
    snapshot(read) {
      return prisma.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY')
          return read(readsOn(tx))
        },
        { isolationLevel: 'RepeatableRead', timeout: SNAPSHOT_TIMEOUT_MS },
      )
    },
  }
}
