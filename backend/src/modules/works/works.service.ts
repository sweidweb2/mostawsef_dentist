import { toDateKey } from '../../../../shared/src/appointment-status.js'
import { toPage } from '../../../../shared/src/page.js'
import { conflict, notFound, validationError } from '../../errors/app-error.js'
import {
  type ActivityAction,
  ActivityActions,
  type ActivityLogger,
} from '../activity-logs/index.js'
import type {
  PaymentWrite,
  PaymentWriteResult,
  WorkRefs,
  WorksRepository,
} from './works.repository.js'
import type {
  CreatePaymentBody,
  CreateWorkBody,
  ListPaymentsQuery,
  ListWorksQuery,
  UpdatePaymentBody,
  UpdateWorkBody,
} from './works.schema.js'
import {
  maxPaymentAmount,
  type PaymentLedger,
  type PaymentResult,
  type PaymentsPage,
  type Work,
  type WorksPage,
} from './works.types.js'

export type WorksService = {
  list: (query: ListWorksQuery) => Promise<WorksPage>
  getById: (id: string) => Promise<Work>
  create: (input: CreateWorkBody) => Promise<Work>
  update: (id: string, input: UpdateWorkBody) => Promise<Work>
  remove: (id: string) => Promise<void>
  listPayments: (workId: string, query: ListPaymentsQuery) => Promise<PaymentsPage>
  createPayment: (workId: string, input: CreatePaymentBody) => Promise<PaymentResult>
  updatePayment: (
    workId: string,
    paymentId: string,
    input: UpdatePaymentBody,
  ) => Promise<PaymentResult>
  removePayment: (workId: string, paymentId: string) => Promise<PaymentResult>
}

const workNotFound = () => notFound('Work not found', 'WORK_NOT_FOUND')
const paymentNotFound = () => notFound('Payment not found', 'PAYMENT_NOT_FOUND')

const REF_ERRORS: Record<keyof WorkRefs, string> = {
  patientId: 'Patient not found',
  doctorId: 'Doctor not found',
  workCategoryId: 'Work category not found',
}

/**
 * The payment rule: a work is never paid more than its total. Lowering or deleting a payment is
 * always allowed (that is how a refund is settled); raising one must stay within the total.
 */
export function isPaymentAllowed(ledger: PaymentLedger): boolean {
  if (ledger.nextAmount <= ledger.previousAmount) return true
  return ledger.nextAmount <= maxPaymentAmount(ledger, ledger.previousAmount)
}

export function createWorksService(
  repository: WorksRepository,
  /** Activity engine (omitted in unit tests). */
  activity?: ActivityLogger,
  /** Clock for "payment date can't be in the future" (the clinic's local day). */
  now: () => Date = () => new Date(),
): WorksService {
  const audit = (action: ActivityAction, entity: string, id: string, workId?: string) =>
    activity?.record({ action, entity, entityId: id, meta: workId ? { workId } : undefined })

  const assertRefsExist = async (refs: Partial<WorkRefs>) => {
    const [missing] = await repository.missingRefs(refs)
    if (missing) throw validationError(REF_ERRORS[missing], { field: missing })
  }

  const assertNotFuture = (paidAt: string | undefined) => {
    if (paidAt && paidAt > toDateKey(now())) {
      throw validationError('Payment date cannot be in the future', { field: 'paidAt' })
    }
  }

  const finish = (result: PaymentWriteResult): Extract<PaymentWriteResult, { status: 'ok' }> => {
    if (result.status === 'work-not-found') throw workNotFound()
    if (result.status === 'payment-not-found') throw paymentNotFound()
    if (result.status === 'refused') {
      throw conflict(
        'The payment is more than what is left to pay on this work',
        'PAYMENT_EXCEEDS_REMAINING',
      )
    }
    return result
  }

  const writePayment = (workId: string, write: PaymentWrite) =>
    repository.writePayment(workId, write, isPaymentAllowed).then(finish)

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
      await assertRefsExist(input)
      const created = await repository.create(input)
      await audit(ActivityActions.WORK_CREATE, 'work', created.id)
      return created
    },

    async update(id, input) {
      await assertRefsExist(input)
      const updated = await repository.update(id, input)
      if (!updated) throw workNotFound()
      await audit(ActivityActions.WORK_UPDATE, 'work', id)
      return updated
    },

    async remove(id) {
      const result = await repository.delete(id)
      if (result === 'not-found') throw workNotFound()
      if (result === 'has-payments') {
        throw conflict(
          'This work has payments. Delete its payments first.',
          'WORK_HAS_PAYMENTS',
        )
      }
      await audit(ActivityActions.WORK_DELETE, 'work', id)
    },

    async listPayments(workId, query) {
      if (!(await repository.findById(workId))) throw workNotFound()
      const { items, total } = await repository.findPaymentsPage(workId, query.page, query.limit)
      return toPage(items, total, query)
    },

    async createPayment(workId, input) {
      assertNotFuture(input.paidAt)
      const { payment, work } = await writePayment(workId, { kind: 'create', input })
      if (payment) await audit(ActivityActions.PAYMENT_CREATE, 'payment', payment.id, workId)
      return { payment, work }
    },

    async updatePayment(workId, paymentId, input) {
      assertNotFuture(input.paidAt)
      const result = await writePayment(workId, { kind: 'update', paymentId, input })
      await audit(ActivityActions.PAYMENT_UPDATE, 'payment', paymentId, workId)
      return { payment: result.payment, work: result.work }
    },

    async removePayment(workId, paymentId) {
      const { work } = await writePayment(workId, { kind: 'delete', paymentId })
      await audit(ActivityActions.PAYMENT_DELETE, 'payment', paymentId, workId)
      return { payment: null, work }
    },
  }
}
