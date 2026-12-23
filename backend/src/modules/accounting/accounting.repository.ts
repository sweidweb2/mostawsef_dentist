import type { PaymentType } from '../../../../shared/src/works.js'
import { fromDbDate, pageArgs, prisma, toDbDate } from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { toWork, workInclude } from '../works/index.js'
import type { AccountingWorkRow } from './accounting.types.js'

/** Sum of one payment type on one day, in whole cents. */
export type DaySum = { day: string; type: PaymentType; cents: number; count: number }

/** One work and its payments in the period (amounts in whole cents, for exact sums). */
export type WorkMoney = Omit<AccountingWorkRow, 'received' | 'refunded' | 'net' | 'count'>

export type AccountingRepository = {
  /** Payments with `from <= paidAt < to`, summed per day and type. */
  sumByDay: (from: string, to: string) => Promise<DaySum[]>
  /** How many works had a payment in the period. */
  countWorks: (from: string, to: string) => Promise<number>
  /** Works with a payment in the period (newest work first), each with only those payments. */
  findWorks: (from: string, to: string, page: number, limit: number) => Promise<WorkMoney[]>
}

const cents = (value: { toNumber: () => number }) => Math.round(value.toNumber() * 100)

const inRange = (from: string, to: string) => ({ gte: toDbDate(from), lt: toDbDate(to) })

export function createAccountingRepository(): AccountingRepository {
  return {
    async sumByDay(from, to) {
      const rows = await prisma.payment.groupBy({
        by: ['paidAt', 'type'],
        where: { paidAt: inRange(from, to) },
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

    countWorks(from, to) {
      return prisma.work.count({ where: { payments: { some: { paidAt: inRange(from, to) } } } })
    },

    async findWorks(from, to, page, limit) {
      const paidAt = inRange(from, to)
      const include = {
        ...workInclude,
        payments: {
          where: { paidAt },
          orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        },
      } satisfies Prisma.WorkInclude
      const rows = await prisma.work.findMany({
        where: { payments: { some: { paidAt } } },
        include,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs({ page, limit }),
      })
      return rows.map((row) => ({
        work: toWork(row),
        payments: row.payments.map((p) => ({
          id: p.id,
          workId: p.workId,
          type: p.type,
          amount: p.amount.toNumber(),
          paidAt: fromDbDate(p.paidAt),
          notes: p.notes,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        })),
      }))
    },
  }
}
