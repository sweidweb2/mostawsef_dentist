import { toDateKey } from '../../../../shared/src/appointment-status.js'
import { toPage } from '../../../../shared/src/page.js'
import { conflict, notFound, validationError } from '../../errors/app-error.js'
import {
  type ActivityAction,
  ActivityActions,
  type ActivityLogger,
  recordAll,
} from '../activity-logs/index.js'
import type {
  PaymentLedger,
  PaymentWrite,
  PaymentWriteResult,
  StoredItem,
  TimelineSource,
  WorkRefs,
  WorksRepository,
} from './works.repository.js'
import type {
  CreatePaymentBody,
  CreateWorkBody,
  DeleteWorkQuery,
  ListPaymentsQuery,
  ListWorksQuery,
  PatientTeethQuery,
  ToothHistoryQuery,
  UpdatePaymentBody,
  UpdateWorkBody,
} from './works.schema.js'
import {
  fromCents,
  type ItemTeethRefusal,
  type PatientTeeth,
  paymentChangeRefusal,
  type PaymentRefusal,
  type PaymentResult,
  type PaymentsPage,
  type PaymentType,
  resolveItemTeeth,
  toCents,
  type ToothHistoryPage,
  type Work,
  type WorkItemInput,
  type WorksPage,
  type WorkTimeline,
  type WorkTimelineDay,
  type WorkTimelineEvent,
  type WorkTimelineItem,
} from './works.types.js'

export type WorksService = {
  list: (query: ListWorksQuery) => Promise<WorksPage>
  getById: (id: string) => Promise<Work>
  create: (input: CreateWorkBody) => Promise<Work>
  update: (id: string, input: UpdateWorkBody) => Promise<Work>
  /** Deletes the work with its payments and links, if its payments are still what was shown. */
  remove: (id: string, expected: DeleteWorkQuery) => Promise<void>
  /** What happened to the work, day by day (see `buildTimeline`). */
  timeline: (workId: string) => Promise<WorkTimeline>
  listPayments: (workId: string, query: ListPaymentsQuery) => Promise<PaymentsPage>
  createPayment: (workId: string, input: CreatePaymentBody) => Promise<PaymentResult>
  updatePayment: (
    workId: string,
    paymentId: string,
    input: UpdatePaymentBody,
  ) => Promise<PaymentResult>
  removePayment: (workId: string, paymentId: string) => Promise<PaymentResult>
  toothHistory: (query: ToothHistoryQuery) => Promise<ToothHistoryPage>
  patientTeeth: (query: PatientTeethQuery) => Promise<PatientTeeth>
}

/** HTTP message for each way an item's teeth can be refused (`resolveItemTeeth`). */
export const TEETH_REFUSALS: Record<ItemTeethRefusal, string> = {
  'invalid-code': 'Not a valid tooth code',
  duplicate: 'Each tooth can appear only once',
  'chart-missing': 'Teeth need the chart they were picked on',
  'wrong-chart': "A tooth isn't on the item's chart",
}

/**
 * The items as they will be stored, their teeth checked. `current` is the edited work (its
 * items' saved teeth are matched by category).
 */
export function resolveItems(
  items: readonly WorkItemInput[],
  current: Pick<Work, 'items'> | null,
): StoredItem[] | ItemTeethRefusal {
  const stored: StoredItem[] = []
  for (const item of items) {
    const saved = current?.items.find((i) => i.workCategoryId === item.workCategoryId) ?? null
    const resolved = resolveItemTeeth(item, saved)
    if (!resolved.ok) return resolved.reason
    stored.push({
      workCategoryId: item.workCategoryId,
      price: item.price,
      quantity: resolved.quantity,
      chartType: resolved.chartType,
      teeth: resolved.teeth,
    })
  }
  return stored
}

const workNotFound = () => notFound('Work not found', 'WORK_NOT_FOUND')

/**
 * Every item and tooth by the day it was done. An item lists the teeth it came with on its own
 * day; teeth added to it on another day show on that day (as "more teeth", `isNew: false`).
 */
function itemsByDay(source: TimelineSource) {
  const byDay = new Map<string, WorkTimelineItem[]>()
  const add = (day: string, item: WorkTimelineItem) =>
    byDay.set(day, [...(byDay.get(day) ?? []), item])
  for (const item of source.items) {
    const teethByDay = new Map<string, string[]>()
    for (const tooth of item.teeth) {
      const day = tooth.addedOn < item.addedOn ? item.addedOn : tooth.addedOn
      teethByDay.set(day, [...(teethByDay.get(day) ?? []), tooth.toothCode])
    }
    add(item.addedOn, {
      workCategory: item.workCategory,
      teeth: teethByDay.get(item.addedOn) ?? [],
      isNew: true,
    })
    for (const [day, teeth] of teethByDay) {
      if (day !== item.addedOn) add(day, { workCategory: item.workCategory, teeth, isNew: false })
    }
  }
  return byDay
}

/**
 * The day the work opened: the date of the appointment it was created in; without one (created on
 * the patient page, or that appointment was deleted since) the day its earliest item was done, else
 * its creation day on the clinic's clock.
 */
function openingDay(source: TimelineSource): string {
  if (source.openedOn) return source.openedOn
  const days = source.items.map((item) => item.addedOn).sort()
  return days[0] ?? toDateKey(source.createdAt)
}

/**
 * A work's timeline: one day per date something happened. The work opened on its opening day
 * (`openingDay`) with the items done that day. Items and teeth done on any other day — before it
 * too, e.g. added today to a work opened in a future appointment — each appointment it was done
 * in, and each payment or refund show on their own days, so nothing on the work is left out.
 * Within a day: opened first, then items added, then the appointments by start time, then the
 * money as recorded. Each day also carries the net paid by its end, so the money's progress reads
 * along the timeline.
 */
export function buildTimeline(workId: string, source: TimelineSource): WorkTimeline {
  const byDate = new Map<string, WorkTimelineEvent[]>()
  const add = (date: string, event: WorkTimelineEvent) =>
    byDate.set(date, [...(byDate.get(date) ?? []), event])

  const openedOn = openingDay(source)
  const items = itemsByDay(source)
  add(openedOn, {
    kind: 'opened',
    at: source.createdAt.toISOString(),
    items: items.get(openedOn) ?? [],
  })
  for (const [day, dayItems] of items) {
    if (day !== openedOn) add(day, { kind: 'items-added', items: dayItems })
  }
  const appointments = [...source.appointments].sort(
    (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime),
  )
  for (const appointment of appointments) add(appointment.date, { kind: 'visit', appointment })
  // Payments come oldest first; a stable sort keeps that order within a day.
  const payments = [...source.payments].sort((a, b) => a.paidAt.localeCompare(b.paidAt))
  for (const payment of payments) add(payment.paidAt, { kind: 'payment', payment })

  let paidCents = 0
  const days: WorkTimelineDay[] = [...byDate.keys()].sort().map((date) => {
    const events = byDate.get(date)!
    for (const event of events) {
      if (event.kind !== 'payment') continue
      const cents = toCents(event.payment.amount)
      paidCents += event.payment.type === 'REFUND' ? -cents : cents
    }
    return { date, events, paidToDate: fromCents(paidCents) }
  })
  return { workId, days }
}
const paymentNotFound = () => notFound('Payment not found', 'PAYMENT_NOT_FOUND')

const REF_ERRORS: Record<keyof WorkRefs, [message: string, field: string]> = {
  patientId: ['Patient not found', 'patientId'],
  doctorId: ['Doctor not found', 'doctorId'],
  workCategoryIds: ['Work category not found', 'items'],
}

const inactiveDoctor = () => validationError('This doctor is inactive', { field: 'doctorId' })
/** Inactive patients keep their works (and can pay for them) but get no new ones. */
const inactivePatient = () => validationError('This patient is inactive', { field: 'patientId' })

const hasVisits = () =>
  conflict('This work is linked to appointments. Remove it from them first.', 'WORK_HAS_VISITS')

/**
 * Whether the write would leave a refund dated before the work's first payment (money can't be
 * given back before it was received). Only the writes that can make that happen are looked at: a
 * refund's date, or a payment moved or deleted.
 */
function refundBeforePayment(write: PaymentWrite, ledger: PaymentLedger): boolean {
  const { previous } = ledger
  const type = write.kind === 'create' ? write.input.type : previous!.type
  const newDate = write.kind === 'delete' ? undefined : write.input.paidAt
  const moves =
    type === 'REFUND' ? newDate !== undefined : write.kind === 'delete' || newDate !== undefined
  if (!moves) return false

  const after = ledger.payments
    .filter((row) => !(write.kind === 'delete' && row.id === previous?.id))
    .map((row) => ({
      type: row.type,
      day: write.kind === 'update' && row.id === previous?.id && newDate ? newDate : row.day,
    }))
  if (write.kind === 'create') after.push({ type, day: write.input.paidAt })
  const first = (t: PaymentType) =>
    after
      .filter((row) => row.type === t)
      .map((row) => row.day)
      .sort()[0]
  const firstRefund = first('REFUND')
  const firstPayment = first('PAYMENT')
  return firstRefund !== undefined && (firstPayment === undefined || firstRefund < firstPayment)
}

/**
 * The money rules of one payment/refund write, against the work's ledger read under its lock:
 * the amounts first (`paymentChangeRefusal`), then the refund dates.
 */
export function refusePaymentWrite(write: PaymentWrite, ledger: PaymentLedger) {
  const { previous } = ledger
  const previousAmount = previous ? fromCents(previous.cents) : 0
  const refundedCents = ledger.payments.reduce(
    (sum, p) => (p.type === 'REFUND' ? sum + p.cents : sum),
    0,
  )
  const reason = paymentChangeRefusal({
    total: fromCents(ledger.totalCents),
    paid: fromCents(ledger.paidCents),
    type: write.kind === 'create' ? write.input.type : previous!.type,
    previousAmount,
    nextAmount: write.kind === 'delete' ? 0 : (write.input.amount ?? previousAmount),
    refunded: fromCents(refundedCents),
  })
  if (reason) return reason
  return refundBeforePayment(write, ledger) ? 'refund-before-payment' : null
}

/** HTTP answer for each way the money rules (`refusePaymentWrite`) can refuse a write. */
export const PAYMENT_REFUSALS: Record<PaymentRefusal, [message: string, code: string]> = {
  'exceeds-remaining': [
    'The payment is more than what is left to pay on this work',
    'PAYMENT_EXCEEDS_REMAINING',
  ],
  'exceeds-refund-due': [
    'The refund is more than what was paid above the total of this work',
    'REFUND_EXCEEDS_DUE',
  ],
  'below-refunded': [
    'The refunds already given back need this payment. Lower or delete the refunds first.',
    'PAYMENT_BELOW_REFUNDED',
  ],
  'refund-before-payment': [
    "A refund can't be dated before the work's first payment",
    'REFUND_BEFORE_PAYMENT',
  ],
}

export function createWorksService(
  repository: WorksRepository,
  /** Activity engine (omitted in unit tests). */
  activity?: ActivityLogger,
  /** Clock for "payment date can't be in the future" (the clinic's local day). */
  now: () => Date = () => new Date(),
): WorksService {
  const audit = (action: ActivityAction, entity: string, id: string) =>
    activity?.record({ action, entity, entityId: id })

  /**
   * Every reference exists, and a newly chosen doctor or category is active. On an edit
   * (`workId`), what the work already has may stay even if it was deactivated since — the work
   * is read only when something inactive was sent or its items' saved teeth matter.
   * Answers the items as they will be stored, teeth checked.
   */
  const assertRefs = async (
    input: Partial<CreateWorkBody>,
    workId?: string,
  ): Promise<StoredItem[] | undefined> => {
    const refs = await repository.checkRefs({
      patientId: input.patientId,
      doctorId: input.doctorId,
      workCategoryIds: input.items?.map((item) => item.workCategoryId),
    })
    const [missing] = refs.missing
    if (missing) {
      const [message, field] = REF_ERRORS[missing]
      throw validationError(message, { field })
    }
    const isInactive = refs.inactiveDoctor || refs.inactiveCategoryIds.length > 0
    // Saved teeth matter only for an item that keeps them (sends no `teeth`).
    const needsSaved = (input.items ?? []).some((item) => item.teeth === undefined)
    const needsCurrent = workId !== undefined && (isInactive || needsSaved)
    const current = needsCurrent ? await repository.findById(workId) : null
    if (needsCurrent && !current) throw workNotFound()

    if (isInactive) {
      if (refs.inactiveDoctor && input.doctorId !== current?.doctorId) throw inactiveDoctor()
      const kept = new Set(current?.items.map((item) => item.workCategoryId))
      if (refs.inactiveCategoryIds.some((id) => !kept.has(id))) {
        throw validationError('This work category is inactive', { field: 'items' })
      }
    }
    if (!input.items) return undefined
    const stored = resolveItems(input.items, current)
    if (typeof stored === 'string') {
      throw validationError(TEETH_REFUSALS[stored], { field: 'items' })
    }
    return stored
  }

  const assertNotFuture = (paidAt: string | undefined) => {
    if (paidAt && paidAt > toDateKey(now())) {
      throw validationError('Payment date cannot be in the future', { field: 'paidAt' })
    }
  }

  const finish = (result: PaymentWriteResult): Extract<PaymentWriteResult, { status: 'ok' }> => {
    if (result.status === 'work-not-found') throw workNotFound()
    if (result.status === 'payment-not-found') throw paymentNotFound()
    if (result.status === 'refused') throw conflict(...PAYMENT_REFUSALS[result.reason])
    return result
  }

  const writePayment = (workId: string, write: PaymentWrite) =>
    repository.writePayment(workId, write, refusePaymentWrite).then(finish)

  /** Payment activity: ids and the row's type only — never amounts (payment data). */
  const auditPayment = (action: ActivityAction, id: string, workId: string, type?: string) =>
    activity?.record({ action, entity: 'payment', entityId: id, meta: { workId, type } })

  return {
    async list(query) {
      const { items, total } = await repository.findPage(query)
      return toPage(items, total, query)
    },

    async getById(id) {
      const work = await repository.findById(id)
      if (!work) throw workNotFound()
      return work
    },

    async create(input) {
      const items = (await assertRefs(input))!
      // Recorded outside an appointment: done today (the clinic's day).
      const created = await repository.create({ ...input, items }, toDateKey(now()))
      if (created === 'doctor-inactive') throw inactiveDoctor()
      if (created === 'patient-inactive') throw inactivePatient()
      await audit(ActivityActions.WORK_CREATE, 'work', created.id)
      return created
    },

    async update(id, input) {
      const { appointmentId, ...fields } = input
      const items = await assertRefs(fields, id)
      // New items and teeth are done today — or on the appointment's day when the edit is made
      // from one of the work's appointments. Kept ones keep their day.
      const day = appointmentId ? { appointmentId } : toDateKey(now())
      const updated = await repository.update(id, { ...fields, items }, day)
      if (updated === 'not-found') throw workNotFound()
      if (updated === 'has-visits') throw hasVisits()
      if (updated === 'doctor-inactive') throw inactiveDoctor()
      if (updated === 'patient-inactive') throw inactivePatient()
      if (updated === 'not-in-appointment') {
        throw validationError('This work is not in this appointment', { field: 'appointmentId' })
      }
      if (updated === 'total-above-refunded') {
        throw conflict(
          'This work has refunds, so its total cannot go above what stays paid. Lower or delete the refunds first, or record the new treatment as a separate work.',
          'WORK_TOTAL_ABOVE_REFUNDED',
        )
      }
      if (updated === 'has-payments') {
        throw conflict(
          'This work has payments, so it stays with its patient and doctor. Delete its payments first.',
          'WORK_HAS_PAYMENTS',
        )
      }
      await audit(ActivityActions.WORK_UPDATE, 'work', id)
      return updated
    },

    async remove(id, expected) {
      const result = await repository.delete(id, expected)
      if (result === 'not-found') throw workNotFound()
      if (result === 'payments-changed') {
        throw conflict(
          "This work's payments changed since you opened it. Check them and delete again.",
          'WORK_PAYMENTS_CHANGED',
        )
      }
      // Each deleted payment and removed link is logged like its own delete, with the reason —
      // ids and types only, never amounts (payment data).
      await recordAll(activity, [
        ...result.payments.map((payment) => ({
          action: ActivityActions.PAYMENT_DELETE,
          entity: 'payment',
          entityId: payment.id,
          meta: { workId: id, type: payment.type, reason: 'work-deleted' },
        })),
        ...result.appointmentIds.map((appointmentId) => ({
          action: ActivityActions.VISIT_DELETE,
          entity: 'appointment',
          entityId: appointmentId,
          meta: { workId: id, reason: 'work-deleted' },
        })),
      ])
      await activity?.record({
        action: ActivityActions.WORK_DELETE,
        entity: 'work',
        entityId: id,
        meta: { payments: result.payments.length, appointments: result.appointmentIds.length },
      })
    },

    async toothHistory(query) {
      const { items, total } = await repository.findToothHistory(
        query.patientId,
        query.tooth,
        query.page,
        query.limit,
      )
      return toPage(items, total, query)
    },

    async patientTeeth(query) {
      const teeth = await repository.findPatientTeeth(query.patientId)
      if (!teeth) throw notFound('Patient not found', 'PATIENT_NOT_FOUND')
      return teeth
    },

    async timeline(workId) {
      const source = await repository.findTimeline(workId)
      if (!source) throw workNotFound()
      return buildTimeline(workId, source)
    },

    async listPayments(workId, query) {
      // The existence check runs alongside the page read (a missing work just reads empty).
      const found = await repository.findPaymentsPage(workId, query.page, query.limit)
      if (!found) throw workNotFound()
      return toPage(found.items, found.total, query)
    },

    async createPayment(workId, input) {
      assertNotFuture(input.paidAt)
      const { payment, work } = await writePayment(workId, { kind: 'create', input })
      if (payment) {
        await auditPayment(ActivityActions.PAYMENT_CREATE, payment.id, workId, payment.type)
      }
      return { payment, work }
    },

    async updatePayment(workId, paymentId, input) {
      assertNotFuture(input.paidAt)
      const { payment, work } = await writePayment(workId, { kind: 'update', paymentId, input })
      await auditPayment(ActivityActions.PAYMENT_UPDATE, paymentId, workId, payment?.type)
      return { payment, work }
    },

    async removePayment(workId, paymentId) {
      const { work } = await writePayment(workId, { kind: 'delete', paymentId })
      await auditPayment(ActivityActions.PAYMENT_DELETE, paymentId, workId)
      return { payment: null, work }
    },
  }
}
