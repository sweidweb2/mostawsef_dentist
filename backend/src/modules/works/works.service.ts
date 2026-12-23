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
  paymentChangeRefusal,
  type PaymentRefusal,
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

const REF_ERRORS: Record<keyof WorkRefs, [message: string, field: string]> = {
  patientId: ['Patient not found', 'patientId'],
  doctorId: ['Doctor not found', 'doctorId'],
  workCategoryIds: ['Work category not found', 'items'],
}

const hasVisits = () =>
  conflict('This work is linked to appointments. Remove it from them first.', 'WORK_HAS_VISITS')

/** HTTP answer for each way the money rule (`paymentChangeRefusal`) can refuse a write. */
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
    'Less would be paid than was already refunded. Lower or delete the refunds first.',
    'PAYMENT_BELOW_REFUNDED',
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

  const assertRefsExist = async (input: Partial<CreateWorkBody>) => {
    const [missing] = await repository.missingRefs({
      patientId: input.patientId,
      doctorId: input.doctorId,
      workCategoryIds: input.items?.map((item) => item.workCategoryId),
    })
    if (missing) {
      const [message, field] = REF_ERRORS[missing]
      throw validationError(message, { field })
    }
  }

  /**
   * A newly chosen doctor or category must be active. On an edit, what the work already has may
   * stay even if it was deactivated since (`current`).
   */
  const assertActive = async (
    input: Partial<CreateWorkBody>,
    current?: { doctorId: string; categoryIds: string[] },
  ) => {
    const doctorId = input.doctorId !== current?.doctorId ? input.doctorId : undefined
    const workCategoryIds = input.items
      ?.map((item) => item.workCategoryId)
      .filter((id) => !current?.categoryIds.includes(id))
    if (!doctorId && !workCategoryIds?.length) return
    const [inactive] = await repository.inactiveRefs({ doctorId, workCategoryIds })
    if (inactive === 'doctorId')
      throw validationError('This doctor is inactive', { field: 'doctorId' })
    if (inactive) throw validationError('This work category is inactive', { field: 'items' })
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
    repository.writePayment(workId, write, paymentChangeRefusal).then(finish)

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
      await assertRefsExist(input)
      await assertActive(input)
      const created = await repository.create(input)
      await audit(ActivityActions.WORK_CREATE, 'work', created.id)
      return created
    },

    async update(id, input) {
      await assertRefsExist(input)
      if (input.doctorId !== undefined || input.items !== undefined) {
        const current = await repository.findById(id)
        if (!current) throw workNotFound()
        await assertActive(input, {
          doctorId: current.doctorId,
          categoryIds: current.items.map((item) => item.workCategoryId),
        })
      }
      const updated = await repository.update(id, input)
      if (updated === 'not-found') throw workNotFound()
      if (updated === 'has-visits') throw hasVisits()
      if (updated === 'has-payments') {
        throw conflict(
          'This work has payments, so it stays with its patient and doctor. Delete its payments first.',
          'WORK_HAS_PAYMENTS',
        )
      }
      await audit(ActivityActions.WORK_UPDATE, 'work', id)
      return updated
    },

    async remove(id) {
      const result = await repository.delete(id)
      if (result === 'not-found') throw workNotFound()
      if (result === 'has-payments') {
        throw conflict('This work has payments. Delete its payments first.', 'WORK_HAS_PAYMENTS')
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
