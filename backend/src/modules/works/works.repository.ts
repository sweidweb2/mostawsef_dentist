import { containsText, fromDbDate, pageArgs, prisma, toDbDate } from '../../database/index.js'
import type { Payment as PaymentRow, Prisma } from '../../generated/prisma/client.js'
import { lockActiveDoctor } from '../doctors/index.js'
import type { ListWorksQuery } from './works.schema.js'
import {
  balanceOf,
  type ChartType,
  type PatientTeeth,
  type Payment,
  type PaymentChange,
  type PaymentInput,
  type PaymentRefusal,
  type PaymentType,
  type PaymentUpdate,
  toCents,
  type ToothHistoryEntry,
  type ToothSettings,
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
    include: {
      workCategory: { select: { id: true, name: true, chartColor: true } },
      // Two-digit codes: text order is the FDI order.
      teeth: { select: { toothCode: true }, orderBy: { toothCode: 'asc' } },
    },
    orderBy: { id: 'asc' },
  },
  // Payment and refund rows: a fully refunded work (net paid 0) still has them.
  _count: { select: { payments: true } },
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
    paymentCount: row._count.payments,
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
      chartType: item.chartType,
      teeth: item.teeth.map((tooth) => tooth.toothCode),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const toPayment = (row: PaymentRow): Payment => ({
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
  toCents(typeof value === 'number' ? value : value.toNumber())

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

/** What `checkRefs` found: references that don't exist, and the given ones that are inactive. */
export type RefsCheck = {
  missing: (keyof WorkRefs)[]
  inactiveDoctor: boolean
  inactiveCategoryIds: string[]
  /** Tooth settings of every category found. */
  toothSettings: Record<string, ToothSettings>
}

/** An item as stored: its teeth and chart already checked by the service. */
export type StoredItem = WorkItemInput & { chartType: ChartType | null; teeth: string[] }

/** A work as written: items with their teeth resolved. */
export type WorkWrite = Omit<WorkInput, 'items'> & { items: StoredItem[] }

/** Total of the items in whole cents. */
const itemsCents = (items: readonly WorkItemInput[]) =>
  items.reduce((sum, item) => sum + cents(item.price) * item.quantity, 0)

const itemRow = (item: StoredItem) => ({
  workCategoryId: item.workCategoryId,
  price: money(cents(item.price)),
  quantity: item.quantity,
  chartType: item.teeth.length > 0 ? item.chartType : null,
})

/** Inserts the items and their teeth (two statements, whatever the count). */
async function createItemsTx(tx: Tx, workId: string, items: readonly StoredItem[]) {
  const rows = await tx.workItem.createManyAndReturn({
    data: items.map((item) => ({ ...itemRow(item), workId })),
    select: { id: true, workCategoryId: true },
  })
  const idOf = new Map(rows.map((row) => [row.workCategoryId, row.id]))
  const teeth = items.flatMap((item) =>
    item.teeth.map((toothCode) => ({ workItemId: idOf.get(item.workCategoryId)!, toothCode })),
  )
  if (teeth.length > 0) await tx.workItemTooth.createMany({ data: teeth })
}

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
export async function createWorkTx(tx: Tx, input: WorkWrite): Promise<Work> {
  const total = itemsCents(input.items)
  const { id } = await tx.work.create({
    data: {
      patientId: input.patientId,
      doctorId: input.doctorId,
      total: money(total),
      paid: money(0),
      remaining: money(total),
    },
    select: { id: true },
  })
  await createItemsTx(tx, id, input.items)
  return toWork(await tx.work.findUniqueOrThrow({ where: { id }, include: workInclude }))
}

/**
 * Whether the write would leave a refund dated before the work's first payment. Only the writes
 * that can make that happen are looked at: a refund's date, or a payment moved later or deleted.
 */
async function refundBeforePayment(
  tx: Tx,
  workId: string,
  write: PaymentWrite,
  previous: PaymentRow | null,
): Promise<boolean> {
  const type = write.kind === 'create' ? write.input.type : previous!.type
  const newDate = write.kind === 'delete' ? undefined : write.input.paidAt
  const moves =
    type === 'REFUND' ? newDate !== undefined : write.kind === 'delete' || newDate !== undefined
  if (!moves) return false

  const rows = await tx.payment.findMany({
    where: { workId },
    select: { id: true, type: true, paidAt: true },
  })
  const after = rows
    .filter((row) => !(write.kind === 'delete' && row.id === previous?.id))
    .map((row) =>
      write.kind === 'update' && row.id === previous?.id && newDate
        ? { type: row.type, day: newDate }
        : { type: row.type, day: fromDbDate(row.paidAt) },
    )
  if (write.kind === 'create') after.push({ type, day: write.input.paidAt })
  const first = (t: PaymentRow['type']) =>
    after
      .filter((row) => row.type === t)
      .map((row) => row.day)
      .sort()[0]
  const firstRefund = first('REFUND')
  const firstPayment = first('PAYMENT')
  return firstRefund !== undefined && (firstPayment === undefined || firstRefund < firstPayment)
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
  const [work, refunds] = await Promise.all([
    tx.work.findUniqueOrThrow({ where: { id: workId }, select: { total: true, paid: true } }),
    tx.payment.aggregate({ where: { workId, type: 'REFUND' }, _sum: { amount: true } }),
  ])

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
    refunded: refunds._sum.amount?.toNumber() ?? 0,
  })
  if (reason) return { status: 'refused', reason }
  if (await refundBeforePayment(tx, workId, write, previous)) {
    return { status: 'refused', reason: 'refund-before-payment' }
  }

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
  /** Which of the given references don't exist, and which are inactive — in one round. */
  checkRefs: (refs: Partial<WorkRefs>) => Promise<RefsCheck>
  /**
   * `'doctor-inactive'` when the doctor was deactivated since the service checked (looked at
   * under a share lock on the doctor, so a parallel deactivation can't slip in between).
   */
  create: (input: WorkWrite) => Promise<Work | 'doctor-inactive'>
  /**
   * `items` replaces the list and recomputes `total`, keeping `remaining = total - paid` (may go
   * negative = refund). The patient and doctor can't change while the work is in appointments
   * or has payments. A newly chosen doctor must still be active (as in `create`).
   */
  update: (
    id: string,
    input: Partial<WorkWrite>,
  ) => Promise<Work | 'not-found' | 'has-visits' | 'has-payments' | 'doctor-inactive'>
  /**
   * Removes the work's links to appointments with it (`unlinkedAppointmentIds`); refused while
   * it has payments.
   */
  delete: (
    id: string,
  ) => Promise<{ unlinkedAppointmentIds: string[] } | 'not-found' | 'has-payments'>
  /** Every item of the patient that included the tooth, newest work first. */
  findToothHistory: (
    patientId: string,
    tooth: string,
    page: number,
    limit: number,
  ) => Promise<{ items: ToothHistoryEntry[]; total: number }>
  /** The patient's teeth with any item on them; null when the patient doesn't exist. */
  findPatientTeeth: (patientId: string) => Promise<PatientTeeth | null>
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

    async checkRefs(refs) {
      const categoryIds = [...new Set(refs.workCategoryIds ?? [])]
      const [patientCount, doctor, categories] = await Promise.all([
        refs.patientId ? prisma.patient.count({ where: { id: refs.patientId } }) : 1,
        refs.doctorId
          ? prisma.doctor.findUnique({ where: { id: refs.doctorId }, select: { isActive: true } })
          : null,
        categoryIds.length > 0
          ? prisma.workCategory.findMany({
              where: { id: { in: categoryIds } },
              select: { id: true, isActive: true, toothSelection: true, quantityMode: true },
            })
          : [],
      ])
      const missing: (keyof WorkRefs)[] = []
      if (patientCount === 0) missing.push('patientId')
      if (refs.doctorId && !doctor) missing.push('doctorId')
      if (categories.length < categoryIds.length) missing.push('workCategoryIds')
      return {
        missing,
        inactiveDoctor: doctor?.isActive === false,
        inactiveCategoryIds: categories.filter((c) => !c.isActive).map((c) => c.id),
        toothSettings: Object.fromEntries(
          categories.map((c) => [
            c.id,
            { toothSelection: c.toothSelection, quantityMode: c.quantityMode },
          ]),
        ),
      }
    },

    async create(input) {
      return prisma.$transaction(async (tx) => {
        if (!(await lockActiveDoctor(tx, input.doctorId))) return 'doctor-inactive' as const
        return createWorkTx(tx, input)
      })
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
        const newDoctor = input.doctorId !== undefined && input.doctorId !== current.doctorId
        if (newDoctor && !(await lockActiveDoctor(tx, input.doctorId!))) {
          return 'doctor-inactive' as const
        }

        const data: Prisma.WorkUncheckedUpdateInput = {
          patientId: input.patientId,
          doctorId: input.doctorId,
        }
        if (input.items !== undefined) {
          // Their teeth go with them (cascade) and are written again from the resolved items.
          await tx.workItem.deleteMany({ where: { workId: id } })
          await createItemsTx(tx, id, input.items)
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
        const links = await tx.visit.findMany({
          where: { workId: id },
          select: { appointmentId: true },
        })
        await tx.visit.deleteMany({ where: { workId: id } })
        await tx.work.delete({ where: { id } })
        return { unlinkedAppointmentIds: links.map((link) => link.appointmentId) }
      })
    },

    async findToothHistory(patientId, tooth, page, limit) {
      const where = { toothCode: tooth, workItem: { work: { patientId } } }
      const [rows, total] = await Promise.all([
        prisma.workItemTooth.findMany({
          where,
          select: {
            workItem: {
              select: {
                id: true,
                chartType: true,
                workCategory: { select: { id: true, name: true } },
                work: {
                  select: {
                    id: true,
                    createdAt: true,
                    doctor: { select: { id: true, name: true } },
                  },
                },
              },
            },
          },
          orderBy: [{ workItem: { work: { createdAt: 'desc' } } }, { id: 'asc' }],
          ...pageArgs({ page, limit }),
        }),
        prisma.workItemTooth.count({ where }),
      ])
      return {
        items: rows.map(({ workItem: item }) => ({
          workItemId: item.id,
          workId: item.work.id,
          createdAt: item.work.createdAt.toISOString(),
          // An item with teeth always has its chart (the service stores both together).
          chartType: item.chartType ?? 'ADULT',
          workCategory: item.workCategory,
          doctor: item.work.doctor,
        })),
        total,
      }
    },

    async findPatientTeeth(patientId) {
      const [exists, rows] = await Promise.all([
        prisma.patient.count({ where: { id: patientId } }),
        // Bounded by the number of teeth (52), whatever the patient's history.
        prisma.workItemTooth.findMany({
          where: { workItem: { work: { patientId } } },
          distinct: ['toothCode'],
          select: { toothCode: true },
          orderBy: { toothCode: 'asc' },
        }),
      ])
      return exists > 0 ? { patientId, teeth: rows.map((row) => row.toothCode) } : null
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
