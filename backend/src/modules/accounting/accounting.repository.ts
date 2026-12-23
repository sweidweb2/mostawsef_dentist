import type { DoctorOption } from '../../../../shared/src/appointments.js'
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

const cents = (value: { toNumber: () => number }) => Math.round(value.toNumber() * 100)

const inRange = (from: string, to: string) => ({ gte: toDbDate(from), lt: toDbDate(to) })

export function createAccountingRepository(): AccountingRepository {
  return {
    async sumByDay(from, to, doctorId) {
      const rows = await prisma.payment.groupBy({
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
      return prisma.work.count({
        where: { doctorId, payments: { some: { paidAt: inRange(from, to) } } },
      })
    },

    findDoctors(from, to) {
      return prisma.doctor.findMany({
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
      const rows = await prisma.work.findMany({
        where: { doctorId, payments: { some: { paidAt } } },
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
