import { containsText, fromDbDate, pageArgs, prisma, toDbDate } from '../../database/index.js'
import type { Payment as PaymentRow, Prisma } from '../../generated/prisma/client.js'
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
  type WorkItemInput,
} from './works.types.js'

type Money = { toNumber: () => number }
export type Tx = Prisma.TransactionClient

export const workInclude = {
  patient: { select: { id: true, fullName: true, fileNumber: true } },
  doctor: { select: { id: true, name: true } },
  // cuid ids grow with time: the order the items were added.
  items: {
    include: { workCategory: { select: { id: true, name: true } } },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.WorkInclude

type WorkRow = Prisma.WorkGetPayload<{ include: typeof workInclude }>

export const toWork = (row: WorkRow): Work => {
  const remaining = row.remaining.toNumber()
  return {
    id: row.id,
    total: row.total.toNumber(),
    paid: row.paid.toNumber(),
    remaining,
    balance: balanceOf(remaining),
    patientId: row.patientId,
    doctorId: row.doctorId,
    patient: row.patient,
    doctor: row.doctor,
    items: row.items.map((item) => ({
      id: item.id,
      workCategoryId: item.workCategoryId,
      workCategory: item.workCategory,
      price: item.price.toNumber(),
      quantity: item.quantity,
      amount: (cents(item.price) * item.quantity) / 100,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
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
  if (query.workCategoryId) {
    and.push({ items: { some: { workCategoryId: query.workCategoryId } } })
  }
  if (query.balance) and.push(BALANCE_WHERE[query.balance])
  if (query.search) {
    const contains = containsText(query.search)
    and.push({ patient: { OR: [{ fullName: contains }, { fileNumber: contains }] } })
  }
  return and.length > 0 ? { AND: and } : {}
}

/** Locks the work's row until the transaction ends, so concurrent payment writes queue up. */
export async function lockWork(tx: Tx, workId: string): Promise<boolean> {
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

export type WorkRefs = {
  patientId: string
  doctorId: string
  /** Every category of the items. */
  workCategoryIds: string[]
}

/** Total of the items in whole cents. */
const itemsCents = (items: readonly WorkItemInput[]) =>
  items.reduce((sum, item) => sum + cents(item.price) * item.quantity, 0)

const itemRows = (items: readonly WorkItemInput[]) =>
  items.map((item) => ({
    workCategoryId: item.workCategoryId,
    price: money(cents(item.price)),
    quantity: item.quantity,
  }))

export type PaymentWrite =
  | { kind: 'create'; input: PaymentInput }
  | { kind: 'update'; paymentId: string; input: PaymentUpdate }
  | { kind: 'delete'; paymentId: string }

export type PaymentWriteResult =
  | { status: 'ok'; payment: Payment | null; work: Work }
  | { status: 'work-not-found' }
  | { status: 'payment-not-found' }
  | { status: 'refused'; reason: PaymentRefusal }

/** Inserts a work with its items (nothing paid yet) inside the caller's transaction. */
export async function createWorkTx(tx: Tx, input: WorkInput): Promise<Work> {
  const total = itemsCents(input.items)
  const row = await tx.work.create({
    data: {
      patientId: input.patientId,
      doctorId: input.doctorId,
      total: money(total),
      paid: money(0),
      remaining: money(total),
      items: { create: itemRows(input.items) },
    },
    include: workInclude,
  })
  return toWork(row)
}

/**
 * One payment/refund write inside the caller's transaction: takes the work's row lock, lets
 * `refuse` (the money rule) see the change, writes it and refreshes the work's totals.
 * A refused write changes nothing; the caller decides whether to roll back its own writes.
 */
export async function writePaymentTx(
  tx: Tx,
  workId: string,
  write: PaymentWrite,
  refuse: (change: PaymentChange) => PaymentRefusal | null,
): Promise<PaymentWriteResult> {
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
}

export type WorksRepository = {
  findPage: (query: ListWorksQuery) => Promise<{ items: Work[]; total: number }>
  findById: (id: string) => Promise<Work | null>
  /** Which of the given references don't exist. */
  missingRefs: (refs: Partial<WorkRefs>) => Promise<(keyof WorkRefs)[]>
  /** Which of the given doctor / categories are inactive (can't be chosen anew). */
  inactiveRefs: (
    refs: Partial<Pick<WorkRefs, 'doctorId' | 'workCategoryIds'>>,
  ) => Promise<('doctorId' | 'workCategoryIds')[]>
  create: (input: WorkInput) => Promise<Work>
  /**
   * `items` replaces the list and recomputes `total`, keeping `remaining = total - paid` (may go
   * negative = refund). The patient and doctor can't change while the work is in appointments,
   * and the patient can't change once it has payments.
   */
  update: (
    id: string,
    input: Partial<WorkInput>,
  ) => Promise<Work | 'not-found' | 'has-visits' | 'has-payments'>
  /** Removes the work's links to appointments with it; refused while it has payments. */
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
          ...pageArgs(query),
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
      const categoryIds = [...new Set(refs.workCategoryIds ?? [])]
      const [patient, doctor, categories] = await Promise.all([
        has(refs.patientId ? prisma.patient.count({ where: { id: refs.patientId } }) : null),
        has(refs.doctorId ? prisma.doctor.count({ where: { id: refs.doctorId } }) : null),
        categoryIds.length > 0
          ? prisma.workCategory.count({ where: { id: { in: categoryIds } } })
          : Promise.resolve(0),
      ])
      const missing: (keyof WorkRefs)[] = []
      if (!patient) missing.push('patientId')
      if (!doctor) missing.push('doctorId')
      if (categories < categoryIds.length) missing.push('workCategoryIds')
      return missing
    },

    async inactiveRefs(refs) {
      const categoryIds = [...new Set(refs.workCategoryIds ?? [])]
      const [doctor, categories] = await Promise.all([
        refs.doctorId
          ? prisma.doctor.count({ where: { id: refs.doctorId, isActive: false } })
          : Promise.resolve(0),
        categoryIds.length > 0
          ? prisma.workCategory.count({ where: { id: { in: categoryIds }, isActive: false } })
          : Promise.resolve(0),
      ])
      const inactive: ('doctorId' | 'workCategoryIds')[] = []
      if (doctor > 0) inactive.push('doctorId')
      if (categories > 0) inactive.push('workCategoryIds')
      return inactive
    },

    async create(input) {
      return createWorkTx(prisma, input)
    },

    async update(id, input) {
      return prisma.$transaction(async (tx) => {
        if (!(await lockWork(tx, id))) return 'not-found' as const
        const current = await tx.work.findUniqueOrThrow({
          where: { id },
          select: { patientId: true, doctorId: true, paid: true },
        })
        // A visit links the work to an appointment of the same patient and doctor.
        const movesPeople =
          (input.patientId !== undefined && input.patientId !== current.patientId) ||
          (input.doctorId !== undefined && input.doctorId !== current.doctorId)
        if (movesPeople && (await tx.visit.count({ where: { workId: id } })) > 0) {
          return 'has-visits' as const
        }
        // Payments are money from this patient, earned by this doctor (accounting counts them
        // per doctor): they can't follow the work to someone else.
        if (movesPeople && (await tx.payment.count({ where: { workId: id } })) > 0) {
          return 'has-payments' as const
        }

        const data: Prisma.WorkUncheckedUpdateInput = {
          patientId: input.patientId,
          doctorId: input.doctorId,
        }
        if (input.items !== undefined) {
          await tx.workItem.deleteMany({ where: { workId: id } })
          await tx.workItem.createMany({
            data: itemRows(input.items).map((row) => ({ ...row, workId: id })),
          })
          const total = itemsCents(input.items)
          data.total = money(total)
          data.remaining = money(total - cents(current.paid))
        }
        return toWork(await tx.work.update({ where: { id }, data, include: workInclude }))
      })
    },

    // Under the work's row lock (payments and links take it too): payments block the delete;
    // links to appointments are removed with the work.
    async delete(id) {
      return prisma.$transaction(async (tx) => {
        if (!(await lockWork(tx, id))) return 'not-found' as const
        if ((await tx.payment.count({ where: { workId: id } })) > 0) return 'has-payments' as const
        await tx.visit.deleteMany({ where: { workId: id } })
        await tx.work.delete({ where: { id } })
        return 'deleted' as const
      })
    },

    async findPaymentsPage(workId, page, limit) {
      const where = { workId }
      const [rows, total] = await Promise.all([
        prisma.payment.findMany({
          where,
          orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          ...pageArgs({ page, limit }),
        }),
        prisma.payment.count({ where }),
      ])
      return { items: rows.map(toPayment), total }
    },

    async writePayment(workId, write, refuse) {
      return prisma.$transaction((tx) => writePaymentTx(tx, workId, write, refuse))
    },
  }
}
