import {
  centsOf,
  containsText,
  fromDbDate,
  fromDbTime,
  pageArgs,
  prisma,
  toDbDate,
  toDbMoney,
} from '../../database/index.js'
import type { Payment as PaymentRow, Prisma } from '../../generated/prisma/client.js'
import { lockActiveDoctor } from '../doctors/index.js'
import { lockActivePatient } from '../patients/index.js'
import type { ListWorksQuery } from './works.schema.js'
import {
  balanceOf,
  type ChartType,
  type PatientTeeth,
  type Payment,
  type PaymentInput,
  type PaymentRefusal,
  type PaymentType,
  type PaymentUpdate,
  sortTeeth,
  toCents,
  TOOTH_TOOLTIP_LIMIT,
  type ToothHistoryEntry,
  type ToothTreatments,
  totalAboveRefunded,
  type Work,
  type WorkBalance,
  type WorkInput,
  type WorkItemInput,
  type WorkTimelineAppointment,
} from './works.types.js'

export type Tx = Prisma.TransactionClient

export const workInclude = {
  patient: { select: { id: true, fullName: true, fileNumber: true } },
  doctor: { select: { id: true, name: true } },
  // cuid ids grow with time: the order the items were added.
  items: {
    include: {
      workCategory: { select: { id: true, name: true } },
      // Two-digit codes: text order is the FDI order.
      teeth: { select: { toothCode: true }, orderBy: { toothCode: 'asc' } },
    },
    orderBy: { id: 'asc' },
  },
  // Payment and refund rows (a fully refunded work, net paid 0, still has them), and links.
  _count: { select: { payments: true, visits: true } },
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
    appointmentCount: row._count.visits,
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
      amount: (centsOf(item.price) * item.quantity) / 100,
      chartType: item.chartType,
      teeth: item.teeth.map((tooth) => tooth.toothCode),
      addedOn: fromDbDate(item.addedOn),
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

/** A payment/refund row of a work, as the money rules need it (amount in whole cents). */
export type StoredPayment = { id: string; type: PaymentType; cents: number; day: string }

/** What a work holds, read under its row lock, when a payment write is checked (whole cents). */
export type PaymentLedger = {
  totalCents: number
  /** Net paid before the write: received − refunded. */
  paidCents: number
  payments: readonly StoredPayment[]
  /** The row being edited or deleted; null for a new one. */
  previous: StoredPayment | null
}

/** The money rules (the works service): why `write` is refused, or null to let it through. */
export type RefusePayment = (write: PaymentWrite, ledger: PaymentLedger) => PaymentRefusal | null

/** Sum of one payment type, in whole cents. */
const sumOf = (payments: readonly StoredPayment[], type: PaymentType) =>
  payments.reduce((sum, p) => (p.type === type ? sum + p.cents : sum), 0)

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
}

/** An item as stored: its teeth and chart already checked by the service. */
export type StoredItem = WorkItemInput & { chartType: ChartType | null; teeth: string[] }

/** A work as written: items with their teeth resolved. */
export type WorkWrite = Omit<WorkInput, 'items'> & { items: StoredItem[] }

/** Total of the items in whole cents. */
const itemsCents = (items: readonly WorkItemInput[]) =>
  items.reduce((sum, item) => sum + toCents(item.price) * item.quantity, 0)

const itemRow = (item: StoredItem) => ({
  workCategoryId: item.workCategoryId,
  price: toDbMoney(toCents(item.price)),
  quantity: item.quantity,
  chartType: item.teeth.length > 0 ? item.chartType : null,
})

/**
 * Inserts the items and their teeth, done on `day` (`YYYY-MM-DD`) — two statements, whatever the
 * count.
 */
async function createItemsTx(tx: Tx, workId: string, items: readonly StoredItem[], day: string) {
  const addedOn = toDbDate(day)
  const rows = await tx.workItem.createManyAndReturn({
    data: items.map((item) => ({ ...itemRow(item), workId, addedOn })),
    select: { id: true, workCategoryId: true },
  })
  const idOf = new Map(rows.map((row) => [row.workCategoryId, row.id]))
  const teeth = items.flatMap((item) =>
    item.teeth.map((toothCode) => ({
      workItemId: idOf.get(item.workCategoryId)!,
      toothCode,
      addedOn,
    })),
  )
  if (teeth.length > 0) await tx.workItemTooth.createMany({ data: teeth })
}

/**
 * Brings the work's items to `items` in place, matched by category: removed items go (their teeth
 * with them), kept items take the new price / quantity / chart and lose or gain teeth, new items
 * are inserted. Rows that stay keep their `addedOn`; new items and teeth are done on `day`.
 * A kept item is updated only when it changed — at most `MAX_WORK_ITEMS` rows, usually none.
 */
async function syncItemsTx(tx: Tx, workId: string, items: readonly StoredItem[], day: string) {
  const current = await tx.workItem.findMany({
    where: { workId },
    select: {
      id: true,
      workCategoryId: true,
      price: true,
      quantity: true,
      chartType: true,
      teeth: { select: { id: true, toothCode: true } },
    },
  })
  const wanted = new Map(items.map((item) => [item.workCategoryId, item]))
  const removedIds = current.filter((row) => !wanted.has(row.workCategoryId)).map((row) => row.id)
  if (removedIds.length > 0) await tx.workItem.deleteMany({ where: { id: { in: removedIds } } })

  const addedOn = toDbDate(day)
  const goneTeeth: string[] = []
  const newTeeth: { workItemId: string; toothCode: string; addedOn: Date }[] = []
  for (const row of current) {
    const item = wanted.get(row.workCategoryId)
    if (!item) continue
    const next = itemRow(item)
    const changed =
      centsOf(row.price) !== toCents(item.price) ||
      row.quantity !== next.quantity ||
      row.chartType !== next.chartType
    if (changed) {
      await tx.workItem.update({
        where: { id: row.id },
        data: { price: next.price, quantity: next.quantity, chartType: next.chartType },
      })
    }
    const had = new Set(row.teeth.map((tooth) => tooth.toothCode))
    const keeps = new Set(item.teeth)
    for (const tooth of row.teeth) if (!keeps.has(tooth.toothCode)) goneTeeth.push(tooth.id)
    for (const toothCode of item.teeth) {
      if (!had.has(toothCode)) newTeeth.push({ workItemId: row.id, toothCode, addedOn })
    }
  }
  if (goneTeeth.length > 0) await tx.workItemTooth.deleteMany({ where: { id: { in: goneTeeth } } })
  if (newTeeth.length > 0) await tx.workItemTooth.createMany({ data: newTeeth })

  const kept = new Set(current.map((row) => row.workCategoryId))
  const added = items.filter((item) => !kept.has(item.workCategoryId))
  if (added.length > 0) await createItemsTx(tx, workId, added, day)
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

/**
 * Inserts a work with its items (nothing paid yet) inside the caller's transaction. The items are
 * done on `day` (`YYYY-MM-DD`).
 */
export async function createWorkTx(tx: Tx, input: WorkWrite, day: string): Promise<Work> {
  const total = itemsCents(input.items)
  const { id } = await tx.work.create({
    data: {
      patientId: input.patientId,
      doctorId: input.doctorId,
      total: toDbMoney(total),
      paid: toDbMoney(0),
      remaining: toDbMoney(total),
    },
    select: { id: true },
  })
  await createItemsTx(tx, id, input.items, day)
  return toWork(await tx.work.findUniqueOrThrow({ where: { id }, include: workInclude }))
}

/** The work's payment rows once `write` is applied (amounts in whole cents). */
function paymentsAfter(
  write: PaymentWrite,
  payments: readonly StoredPayment[],
  written: PaymentRow | null,
): StoredPayment[] {
  if (write.kind === 'delete') return payments.filter((p) => p.id !== write.paymentId)
  const row: StoredPayment = {
    id: written!.id,
    type: written!.type,
    cents: centsOf(written!.amount),
    day: fromDbDate(written!.paidAt),
  }
  return write.kind === 'create'
    ? [...payments, row]
    : payments.map((p) => (p.id === row.id ? row : p))
}

/**
 * One payment/refund write in a transaction: takes the work's row lock, lets `refuse` (the money
 * rules) see the write against the work's ledger, writes it and refreshes the work's totals.
 * A refused write changes nothing. The work's payments are read once, under the lock: the rules
 * and the new totals (paid = money received − money refunded) both come from that read.
 */
async function writePaymentTx(
  tx: Tx,
  workId: string,
  write: PaymentWrite,
  refuse: RefusePayment,
): Promise<PaymentWriteResult> {
  if (!(await lockWork(tx, workId))) return { status: 'work-not-found' }
  const [work, rows] = await Promise.all([
    tx.work.findUniqueOrThrow({ where: { id: workId }, select: { total: true, paid: true } }),
    tx.payment.findMany({
      where: { workId },
      select: { id: true, type: true, amount: true, paidAt: true },
    }),
  ])
  const payments: StoredPayment[] = rows.map((row) => ({
    id: row.id,
    type: row.type,
    cents: centsOf(row.amount),
    day: fromDbDate(row.paidAt),
  }))

  let previous: StoredPayment | null = null
  if (write.kind !== 'create') {
    previous = payments.find((p) => p.id === write.paymentId) ?? null
    if (!previous) return { status: 'payment-not-found' }
  }
  const reason = refuse(write, {
    totalCents: centsOf(work.total),
    paidCents: centsOf(work.paid),
    payments,
    previous,
  })
  if (reason) return { status: 'refused', reason }

  let payment: PaymentRow | null = null
  if (write.kind === 'create') {
    payment = await tx.payment.create({
      data: {
        workId,
        type: write.input.type,
        amount: toDbMoney(toCents(write.input.amount)),
        paidAt: toDbDate(write.input.paidAt),
        notes: write.input.notes,
      },
    })
  } else if (write.kind === 'update') {
    const { amount, paidAt, notes } = write.input
    payment = await tx.payment.update({
      where: { id: write.paymentId },
      data: {
        amount: amount === undefined ? undefined : toDbMoney(toCents(amount)),
        paidAt: paidAt === undefined ? undefined : toDbDate(paidAt),
        notes,
      },
    })
  } else {
    await tx.payment.delete({ where: { id: write.paymentId } })
  }

  // The cached `paid` / `remaining`, recomputed from every payment row (as they are now).
  const after = paymentsAfter(write, payments, payment)
  const paidCents = sumOf(after, 'PAYMENT') - sumOf(after, 'REFUND')
  const updated = await tx.work.update({
    where: { id: workId },
    data: { paid: toDbMoney(paidCents), remaining: toDbMoney(centsOf(work.total) - paidCents) },
    include: workInclude,
  })
  return { status: 'ok', payment: payment ? toPayment(payment) : null, work: toWork(updated) }
}

/** An item as the timeline sees it: the day it was done, and each tooth's day. */
export type TimelineItem = {
  workCategory: { id: string; name: string }
  addedOn: string
  teeth: { toothCode: string; addedOn: string }[]
}

/** What a work's timeline is built from (see `buildTimeline` in the service). */
export type TimelineSource = {
  createdAt: Date
  /** The date of the appointment the work was created in, if any (its real opening day). */
  openedOn: string | null
  /** In the order they were added. */
  items: TimelineItem[]
  /** Oldest first (as recorded). */
  payments: Payment[]
  appointments: WorkTimelineAppointment[]
}

/** What deleting a work removed with it. */
export type DeleteResult = {
  payments: { id: string; type: PaymentType }[]
  appointmentIds: string[]
}

/**
 * Most payments / appointments read for one timeline. A work has a handful of each; the cap only
 * keeps a runaway record from building an unbounded answer.
 */
export const TIMELINE_LIMIT = 500

/**
 * Most tooth rows read for one patient's chart tooltips (52 teeth × a handful of items, with room).
 * The chart's teeth and counts don't depend on it.
 */
export const PATIENT_TEETH_LIMIT = 2000

export type WorksRepository = {
  findPage: (query: ListWorksQuery) => Promise<{ items: Work[]; total: number }>
  findById: (id: string) => Promise<Work | null>
  /** Which of the given references don't exist, and which are inactive — in one round. */
  checkRefs: (refs: Partial<WorkRefs>) => Promise<RefsCheck>
  /**
   * The items are done on `day` (`YYYY-MM-DD`). `'doctor-inactive'` / `'patient-inactive'` when
   * the doctor or patient is inactive (looked at under a share lock on their row, so a parallel
   * deactivation can't slip in between).
   */
  create: (input: WorkWrite, day: string) => Promise<Work | 'doctor-inactive' | 'patient-inactive'>
  /**
   * `items` brings the list to these (in place, by category: see `syncItemsTx`; new items and
   * teeth are done on `day`, or on the date of the appointment `{ appointmentId }` the edit is
   * made from — `'not-in-appointment'` when the work isn't linked to it) and recomputes `total`,
   * keeping `remaining = total - paid` (may go negative = refund). While the work has refunds the
   * total can't rise above what stays paid (`'total-above-refunded'`, see `totalAboveRefunded`).
   * The patient and doctor can't change while the work is in appointments or has payments. A
   * newly chosen doctor / patient must still be active (as in `create`).
   */
  update: (
    id: string,
    input: Partial<WorkWrite>,
    day: string | { appointmentId: string },
  ) => Promise<
    | Work
    | 'not-found'
    | 'has-visits'
    | 'has-payments'
    | 'doctor-inactive'
    | 'patient-inactive'
    | 'not-in-appointment'
    | 'total-above-refunded'
  >
  /**
   * Deletes the work with its payments and its links to appointments, under its row lock.
   * `'payments-changed'` (nothing deleted) when its payments are no longer `expected` — the count
   * and net paid the user was shown.
   */
  delete: (
    id: string,
    expected: { payments: number; cents: number },
  ) => Promise<DeleteResult | 'not-found' | 'payments-changed'>
  /** Every item of the patient that included the tooth, newest work first. */
  findToothHistory: (
    patientId: string,
    tooth: string,
    page: number,
    limit: number,
  ) => Promise<{ items: ToothHistoryEntry[]; total: number }>
  /**
   * The patient's teeth with any item on them, sorted, and each tooth's latest treatments; null
   * when the patient doesn't exist.
   */
  findPatientTeeth: (patientId: string) => Promise<PatientTeeth | null>
  /** The work's payments and appointments, for its timeline; null when the work doesn't exist. */
  findTimeline: (workId: string) => Promise<TimelineSource | null>
  /** A page of the work's payments; null when the work doesn't exist. */
  findPaymentsPage: (
    workId: string,
    page: number,
    limit: number,
  ) => Promise<{ items: Payment[]; total: number } | null>
  /**
   * Writes one payment/refund under the work's row lock and refreshes the work's totals in the
   * same transaction. `refuse` holds the business rules: it sees the write and may refuse it.
   */
  writePayment: (
    workId: string,
    write: PaymentWrite,
    refuse: RefusePayment,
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
              select: { id: true, isActive: true },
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
      }
    },

    async create(input, day) {
      return prisma.$transaction(async (tx) => {
        if (!(await lockActiveDoctor(tx, input.doctorId))) return 'doctor-inactive' as const
        if (!(await lockActivePatient(tx, input.patientId))) return 'patient-inactive' as const
        return createWorkTx(tx, input, day)
      })
    },

    async update(id, input, day) {
      return prisma.$transaction(async (tx) => {
        if (!(await lockWork(tx, id))) return 'not-found' as const
        const current = await tx.work.findUniqueOrThrow({
          where: { id },
          select: { patientId: true, doctorId: true, total: true, paid: true },
        })
        // Made from one of the work's appointments: its new items are done on that day.
        let itemsDay: string
        if (typeof day === 'string') {
          itemsDay = day
        } else {
          const link = await tx.visit.findUnique({
            where: { appointmentId_workId: { appointmentId: day.appointmentId, workId: id } },
            select: { appointment: { select: { date: true } } },
          })
          if (!link) return 'not-in-appointment' as const
          itemsDay = fromDbDate(link.appointment.date)
        }
        // A visit links the work to an appointment of the same patient and doctor.
        const movesPeople =
          (input.patientId !== undefined && input.patientId !== current.patientId) ||
          (input.doctorId !== undefined && input.doctorId !== current.doctorId)
        if (movesPeople) {
          const [visits, payments] = await Promise.all([
            tx.visit.count({ where: { workId: id } }),
            tx.payment.count({ where: { workId: id } }),
          ])
          if (visits > 0) return 'has-visits' as const
          // Payments are money from this patient, earned by this doctor (accounting counts them
          // per doctor): they can't follow the work to someone else.
          if (payments > 0) return 'has-payments' as const
        }
        const newDoctor = input.doctorId !== undefined && input.doctorId !== current.doctorId
        if (newDoctor && !(await lockActiveDoctor(tx, input.doctorId!))) {
          return 'doctor-inactive' as const
        }
        const newPatient = input.patientId !== undefined && input.patientId !== current.patientId
        if (newPatient && !(await lockActivePatient(tx, input.patientId!))) {
          return 'patient-inactive' as const
        }

        const data: Prisma.WorkUncheckedUpdateInput = {
          patientId: input.patientId,
          doctorId: input.doctorId,
        }
        if (input.items !== undefined) {
          const total = itemsCents(input.items)
          // Payments can't change meanwhile: they take the work's row lock too.
          if (total > centsOf(current.total) && total > centsOf(current.paid)) {
            const refunds = await tx.payment.aggregate({
              where: { workId: id, type: 'REFUND' },
              _sum: { amount: true },
            })
            const refunded = refunds._sum.amount ? centsOf(refunds._sum.amount) : 0
            const raised = totalAboveRefunded({
              total: centsOf(current.total) / 100,
              nextTotal: total / 100,
              paid: centsOf(current.paid) / 100,
              refunded: refunded / 100,
            })
            if (raised) return 'total-above-refunded' as const
          }
          await syncItemsTx(tx, id, input.items, itemsDay)
          data.total = toDbMoney(total)
          data.remaining = toDbMoney(total - centsOf(current.paid))
        }
        return toWork(await tx.work.update({ where: { id }, data, include: workInclude }))
      })
    },

    // Under the work's row lock (payments and links take it too), so what was checked is what
    // goes. Payments are deleted explicitly (their relation stays `Restrict`: nothing else may drop
    // money rows); items and teeth go by cascade.
    async delete(id, expected) {
      return prisma.$transaction(async (tx) => {
        if (!(await lockWork(tx, id))) return 'not-found' as const
        const [payments, links] = await Promise.all([
          tx.payment.findMany({
            where: { workId: id },
            select: { id: true, type: true, amount: true },
          }),
          tx.visit.findMany({ where: { workId: id }, select: { appointmentId: true } }),
        ])
        const netCents = payments.reduce(
          (sum, p) => sum + (p.type === 'REFUND' ? -centsOf(p.amount) : centsOf(p.amount)),
          0,
        )
        if (payments.length !== expected.payments || netCents !== expected.cents) {
          return 'payments-changed' as const
        }
        if (payments.length > 0) await tx.payment.deleteMany({ where: { workId: id } })
        if (links.length > 0) await tx.visit.deleteMany({ where: { workId: id } })
        await tx.work.delete({ where: { id } })
        return {
          payments: payments.map((p) => ({ id: p.id, type: p.type })),
          appointmentIds: links.map((link) => link.appointmentId),
        }
      })
    },

    async findToothHistory(patientId, tooth, page, limit) {
      const where = { toothCode: tooth, workItem: { work: { patientId } } }
      const [rows, total] = await Promise.all([
        prisma.workItemTooth.findMany({
          where,
          select: {
            addedOn: true,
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
          // The day the tooth was done, newest first; the work's recording time breaks ties.
          orderBy: [
            { addedOn: 'desc' },
            { workItem: { work: { createdAt: 'desc' } } },
            { id: 'asc' },
          ],
          ...pageArgs({ page, limit }),
        }),
        prisma.workItemTooth.count({ where }),
      ])
      return {
        items: rows.map(({ addedOn, workItem: item }) => ({
          workItemId: item.id,
          workId: item.work.id,
          createdAt: item.work.createdAt.toISOString(),
          addedOn: fromDbDate(addedOn),
          // An item with teeth always has its chart (the service stores both together).
          chartType: item.chartType ?? 'ADULT',
          workCategory: item.workCategory,
          doctor: item.work.doctor,
        })),
        total,
      }
    },

    // Two reads for the whole chart: every treated tooth with its exact count, and the newest tooth
    // rows with what the tooltip shows. A patient has at most 52 teeth and a handful of items on
    // each; the cap only keeps a runaway record from building an unbounded answer.
    async findPatientTeeth(patientId) {
      const where = { workItem: { work: { patientId } } }
      const [exists, counts, rows] = await Promise.all([
        prisma.patient.count({ where: { id: patientId } }),
        // Every treated tooth and its exact count: at most one row per tooth (52), whatever the
        // cap below leaves out.
        prisma.workItemTooth.groupBy({ by: ['toothCode'], where, _count: { _all: true } }),
        prisma.workItemTooth.findMany({
          where,
          select: {
            toothCode: true,
            addedOn: true,
            workItem: {
              select: {
                id: true,
                workCategory: { select: { id: true, name: true } },
                work: { select: { id: true, doctor: { select: { id: true, name: true } } } },
              },
            },
          },
          orderBy: [
            { addedOn: 'desc' },
            { workItem: { work: { createdAt: 'desc' } } },
            { id: 'asc' },
          ],
          take: PATIENT_TEETH_LIMIT,
        }),
      ])
      if (exists === 0) return null
      const treatments: Record<string, ToothTreatments> = {}
      for (const count of counts) {
        treatments[count.toothCode] = { latest: [], total: count._count._all }
      }
      // The newest rows fill each tooth's tooltip; past the cap a tooth keeps its total and its
      // place on the chart, and a click on it still lists all of its history.
      for (const row of rows) {
        const entry = treatments[row.toothCode]
        if (entry && entry.latest.length < TOOTH_TOOLTIP_LIMIT) {
          entry.latest.push({
            workItemId: row.workItem.id,
            workId: row.workItem.work.id,
            workCategory: row.workItem.workCategory,
            addedOn: fromDbDate(row.addedOn),
            doctor: row.workItem.work.doctor,
          })
        }
      }
      return { patientId, teeth: sortTeeth(Object.keys(treatments)), treatments }
    },

    async findTimeline(workId) {
      const row = await prisma.work.findUnique({
        where: { id: workId },
        select: {
          createdAt: true,
          items: {
            select: {
              addedOn: true,
              workCategory: { select: { id: true, name: true } },
              teeth: { select: { toothCode: true, addedOn: true }, orderBy: { toothCode: 'asc' } },
            },
            orderBy: { id: 'asc' },
          },
          payments: {
            orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            take: TIMELINE_LIMIT,
          },
          visits: {
            select: {
              createdHere: true,
              appointment: {
                select: {
                  id: true,
                  date: true,
                  startTime: true,
                  endTime: true,
                  status: true,
                  notes: true,
                  doctor: { select: { id: true, name: true } },
                },
              },
            },
            orderBy: [{ appointment: { date: 'asc' } }, { appointment: { startTime: 'asc' } }],
            take: TIMELINE_LIMIT,
          },
        },
      })
      if (!row) return null
      const origin = row.visits.find((visit) => visit.createdHere)
      return {
        createdAt: row.createdAt,
        openedOn: origin ? fromDbDate(origin.appointment.date) : null,
        items: row.items.map((item) => ({
          workCategory: item.workCategory,
          addedOn: fromDbDate(item.addedOn),
          teeth: item.teeth.map((tooth) => ({
            toothCode: tooth.toothCode,
            addedOn: fromDbDate(tooth.addedOn),
          })),
        })),
        payments: row.payments.map(toPayment),
        appointments: row.visits.map(({ appointment: a }) => ({
          id: a.id,
          date: fromDbDate(a.date),
          startTime: fromDbTime(a.startTime),
          endTime: fromDbTime(a.endTime),
          status: a.status,
          notes: a.notes,
          doctor: a.doctor,
        })),
      }
    },

    async findPaymentsPage(workId, page, limit) {
      const where = { workId }
      const [exists, rows, total] = await Promise.all([
        prisma.work.count({ where: { id: workId } }),
        prisma.payment.findMany({
          where,
          orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          ...pageArgs({ page, limit }),
        }),
        prisma.payment.count({ where }),
      ])
      return exists > 0 ? { items: rows.map(toPayment), total } : null
    },

    async writePayment(workId, write, refuse) {
      return prisma.$transaction((tx) => writePaymentTx(tx, workId, write, refuse))
    },
  }
}
