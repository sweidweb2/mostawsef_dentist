import {
  fromDbDate,
  hasPrismaCode,
  prisma,
  PrismaErrorCodes,
  toDbDate,
} from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { ListWorksQuery } from './works.schema.js'
import {
  balanceOf,
  type Payment,
  type PaymentChange,
  type PaymentInput,
  type PaymentRefusal,
  type PaymentType,
  type PaymentUpdate,
  type Work,
  type WorkBalance,
  type WorkInput,
} from './works.types.js'

type Money = { toNumber: () => number }
type Tx = Prisma.TransactionClient

const workInclude = {
  patient: { select: { id: true, fullName: true, fileNumber: true } },
  doctor: { select: { id: true, name: true } },
  workCategory: { select: { id: true, name: true } },
} as const

type WorkRow = {
  id: string
  total: Money
  paid: Money
  remaining: Money
  patientId: string
  doctorId: string
  workCategoryId: string
  createdAt: Date
  updatedAt: Date
  patient: { id: string; fullName: string; fileNumber: string }
  doctor: { id: string; name: string }
  workCategory: { id: string; name: string }
}

const toWork = (row: WorkRow): Work => {
  const remaining = row.remaining.toNumber()
  return {
    id: row.id,
    total: row.total.toNumber(),
    paid: row.paid.toNumber(),
    remaining,
    balance: balanceOf(remaining),
    patientId: row.patientId,
    doctorId: row.doctorId,
    workCategoryId: row.workCategoryId,
    patient: row.patient,
    doctor: row.doctor,
    workCategory: row.workCategory,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

type PaymentRow = {
  id: string
  workId: string
  type: PaymentType
  amount: Money
  paidAt: Date
  notes: string | null
  createdAt: Date
  updatedAt: Date
}

const toPayment = (row: PaymentRow): Payment => ({
  id: row.id,
  workId: row.workId,
  type: row.type,
  amount: row.amount.toNumber(),
  paidAt: fromDbDate(row.paidAt),
  notes: row.notes,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

/** Money as an exact 2-decimal string for a `Decimal(12, 2)` column. */
const money = (cents: number) => (cents / 100).toFixed(2)
const cents = (value: Money | number) =>
  Math.round((typeof value === 'number' ? value : value.toNumber()) * 100)

const BALANCE_WHERE: Record<WorkBalance, Prisma.WorkWhereInput> = {
  due: { remaining: { gt: 0 } },
  settled: { remaining: 0 },
  refund: { remaining: { lt: 0 } },
}

/** Filters of the works table → Prisma `where` (all given filters AND-ed). */
export function worksWhere(query: Partial<ListWorksQuery>): Prisma.WorkWhereInput {
  const and: Prisma.WorkWhereInput[] = []
  if (query.patientId) and.push({ patientId: query.patientId })
  if (query.doctorId) and.push({ doctorId: query.doctorId })
  if (query.workCategoryId) and.push({ workCategoryId: query.workCategoryId })
  if (query.balance) and.push(BALANCE_WHERE[query.balance])
  if (query.search) {
    const contains = { contains: query.search, mode: 'insensitive' as const }
    and.push({ patient: { OR: [{ fullName: contains }, { fileNumber: contains }] } })
  }
  return and.length > 0 ? { AND: and } : {}
}

/** Locks the work's row until the transaction ends, so concurrent payment writes queue up. */
async function lockWork(tx: Tx, workId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "works" WHERE "id" = ${workId} FOR UPDATE`
  return rows.length > 0
}

/**
 * Recomputes the cached `paid` / `remaining` from the payments (inside the lock):
 * paid = money received − money refunded.
 */
async function syncTotals(tx: Tx, workId: string): Promise<WorkRow> {
  const [work, sums] = await Promise.all([
    tx.work.findUniqueOrThrow({ where: { id: workId }, select: { total: true } }),
    tx.payment.groupBy({ by: ['type'], where: { workId }, _sum: { amount: true } }),
  ])
  const sumOf = (type: PaymentType) => {
    const amount = sums.find((s) => s.type === type)?._sum.amount
    return amount ? cents(amount) : 0
  }
  const paidCents = sumOf('PAYMENT') - sumOf('REFUND')
  return tx.work.update({
    where: { id: workId },
    data: { paid: money(paidCents), remaining: money(cents(work.total) - paidCents) },
    include: workInclude,
  })
}

export type WorkRefs = Pick<WorkInput, 'patientId' | 'doctorId' | 'workCategoryId'>

export type PaymentWrite =
  | { kind: 'create'; input: PaymentInput }
  | { kind: 'update'; paymentId: string; input: PaymentUpdate }
  | { kind: 'delete'; paymentId: string }

export type PaymentWriteResult =
  | { status: 'ok'; payment: Payment | null; work: Work }
  | { status: 'work-not-found' }
  | { status: 'payment-not-found' }
  | { status: 'refused'; reason: PaymentRefusal }

export type WorksRepository = {
  findPage: (query: ListWorksQuery) => Promise<{ items: Work[]; total: number }>
  findById: (id: string) => Promise<Work | null>
  /** Which of the given references don't exist. */
  missingRefs: (refs: Partial<WorkRefs>) => Promise<(keyof WorkRefs)[]>
  create: (input: WorkInput) => Promise<Work>
  /** Keeps `remaining = total - paid` (may go negative = refund). null when missing. */
  update: (id: string, input: Partial<WorkInput>) => Promise<Work | null>
  delete: (id: string) => Promise<'deleted' | 'not-found' | 'has-payments'>
  findPaymentsPage: (
    workId: string,
    page: number,
    limit: number,
  ) => Promise<{ items: Payment[]; total: number }>
  /**
   * Writes one payment/refund under the work's row lock and refreshes the work's totals in the
   * same transaction. `refuse` is the business rule: it sees the change and may refuse it.
   */
  writePayment: (
    workId: string,
    write: PaymentWrite,
    refuse: (change: PaymentChange) => PaymentRefusal | null,
  ) => Promise<PaymentWriteResult>
}

export function createWorksRepository(): WorksRepository {
  return {
    async findPage(query) {
      const where = worksWhere(query)
      const dir = query.sort === 'oldest' ? 'asc' : 'desc'
      const [rows, total] = await Promise.all([
        prisma.work.findMany({
          where,
          include: workInclude,
          orderBy: [{ createdAt: dir }, { id: 'asc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        prisma.work.count({ where }),
      ])
      return { items: rows.map(toWork), total }
    },

    async findById(id) {
      const row = await prisma.work.findUnique({ where: { id }, include: workInclude })
      return row ? toWork(row) : null
    },

    async missingRefs(refs) {
      const has = async (count: Promise<number> | null) => (count ? (await count) > 0 : true)
      const [patient, doctor, category] = await Promise.all([
        has(refs.patientId ? prisma.patient.count({ where: { id: refs.patientId } }) : null),
        has(refs.doctorId ? prisma.doctor.count({ where: { id: refs.doctorId } }) : null),
        has(
          refs.workCategoryId
            ? prisma.workCategory.count({ where: { id: refs.workCategoryId } })
            : null,
        ),
      ])
      const missing: (keyof WorkRefs)[] = []
      if (!patient) missing.push('patientId')
      if (!doctor) missing.push('doctorId')
      if (!category) missing.push('workCategoryId')
      return missing
    },

    async create(input) {
      const row = await prisma.work.create({
        data: {
          patientId: input.patientId,
          doctorId: input.doctorId,
          workCategoryId: input.workCategoryId,
          total: money(cents(input.total)),
          paid: money(0),
          remaining: money(cents(input.total)),
        },
        include: workInclude,
      })
      return toWork(row)
    },

    async update(id, input) {
      return prisma.$transaction(async (tx) => {
        if (!(await lockWork(tx, id))) return null
        const data: Prisma.WorkUncheckedUpdateInput = {
          patientId: input.patientId,
          doctorId: input.doctorId,
          workCategoryId: input.workCategoryId,
        }
        if (input.total !== undefined) {
          const { paid } = await tx.work.findUniqueOrThrow({
            where: { id },
            select: { paid: true },
          })
          data.total = money(cents(input.total))
          data.remaining = money(cents(input.total) - cents(paid))
        }
        return toWork(await tx.work.update({ where: { id }, data, include: workInclude }))
      })
    },

    async delete(id) {
      if ((await prisma.payment.count({ where: { workId: id } })) > 0) return 'has-payments'
      try {
        const { count } = await prisma.work.deleteMany({ where: { id } })
        return count > 0 ? 'deleted' : 'not-found'
      } catch (error) {
        // A payment was added between the check and the delete.
        if (hasPrismaCode(error, PrismaErrorCodes.FOREIGN_KEY)) return 'has-payments'
        throw error
      }
    },

    async findPaymentsPage(workId, page, limit) {
      const where = { workId }
      const [rows, total] = await Promise.all([
        prisma.payment.findMany({
          where,
          orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.payment.count({ where }),
      ])
      return { items: rows.map(toPayment), total }
    },

    async writePayment(workId, write, refuse) {
      return prisma.$transaction(async (tx): Promise<PaymentWriteResult> => {
        if (!(await lockWork(tx, workId))) return { status: 'work-not-found' }
        const work = await tx.work.findUniqueOrThrow({
          where: { id: workId },
          select: { total: true, paid: true },
        })

        let previous: PaymentRow | null = null
        if (write.kind !== 'create') {
          previous = await tx.payment.findFirst({ where: { id: write.paymentId, workId } })
          if (!previous) return { status: 'payment-not-found' }
        }
        const nextAmount =
          write.kind === 'delete'
            ? 0
            : (write.input.amount ?? (previous ? previous.amount.toNumber() : 0))
        const reason = refuse({
          total: work.total.toNumber(),
          paid: work.paid.toNumber(),
          type: write.kind === 'create' ? write.input.type : (previous?.type ?? 'PAYMENT'),
          previousAmount: previous ? previous.amount.toNumber() : 0,
          nextAmount,
        })
        if (reason) return { status: 'refused', reason }

        let payment: PaymentRow | null = null
        if (write.kind === 'create') {
          payment = await tx.payment.create({
            data: {
              workId,
              type: write.input.type,
              amount: money(cents(write.input.amount)),
              paidAt: toDbDate(write.input.paidAt),
              notes: write.input.notes,
            },
          })
        } else if (write.kind === 'update') {
          const { amount, paidAt, notes } = write.input
          payment = await tx.payment.update({
            where: { id: write.paymentId },
            data: {
              amount: amount === undefined ? undefined : money(cents(amount)),
              paidAt: paidAt === undefined ? undefined : toDbDate(paidAt),
              notes,
            },
          })
        } else {
          await tx.payment.delete({ where: { id: write.paymentId } })
        }

        const updated = await syncTotals(tx, workId)
        return { status: 'ok', payment: payment ? toPayment(payment) : null, work: toWork(updated) }
      })
    },
  }
}
