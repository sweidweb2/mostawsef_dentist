import { describe, expect, it, vi } from 'vitest'

import { balanceOf, maxPaymentAmount } from '../../../shared/src/works.js'
import { AppError } from '../../src/errors/app-error.js'
import type { WorksRepository } from '../../src/modules/works/works.repository.js'
import {
  createPaymentBodySchema,
  createWorkBodySchema,
  listWorksQuerySchema,
  updatePaymentBodySchema,
  updateWorkBodySchema,
} from '../../src/modules/works/works.schema.js'
import { createWorksService, isPaymentAllowed } from '../../src/modules/works/works.service.js'
import type { PaymentLedger, Work } from '../../src/modules/works/works.types.js'

const work: Work = {
  id: 'w1',
  total: 100,
  paid: 40,
  remaining: 60,
  balance: 'due',
  patientId: 'p1',
  doctorId: 'd1',
  workCategoryId: 'c1',
  patient: { id: 'p1', fullName: 'Lina Haddad', fileNumber: 'F-1' },
  doctor: { id: 'd1', name: 'Dr. Sami' },
  workCategory: { id: 'c1', name: 'Filling' },
  createdAt: 'x',
  updatedAt: 'x',
}

/** Runs the service's rule against a fixed ledger, like the real repository does. */
function ledgerWrite(ledger: Omit<PaymentLedger, 'nextAmount' | 'previousAmount'>) {
  return vi.fn<WorksRepository['writePayment']>(async (_workId, write, allow) => {
    const previousAmount = write.kind === 'create' ? 0 : 30
    const nextAmount = write.kind === 'delete' ? 0 : (write.input.amount ?? previousAmount)
    if (!allow({ ...ledger, previousAmount, nextAmount })) return { status: 'refused' }
    return { status: 'ok', payment: null, work }
  })
}

function fakeRepository(overrides: Partial<WorksRepository> = {}): WorksRepository {
  return {
    findPage: async () => ({ items: [], total: 0 }),
    findById: async (id) => (id === 'w1' ? work : null),
    missingRefs: async () => [],
    create: async () => work,
    update: async (id) => (id === 'w1' ? work : null),
    delete: async () => 'deleted',
    findPaymentsPage: async () => ({ items: [], total: 0 }),
    writePayment: ledgerWrite({ total: 100, paid: 40 }),
    ...overrides,
  }
}

const NOW = () => new Date(2026, 11, 23, 10, 0)

const failureOf = async (promise: Promise<unknown>) => {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof AppError ? [error.status, error.code] : error
  }
}

describe('money rules (shared)', () => {
  it('derives the balance from what is left', () => {
    expect(balanceOf(10)).toBe('due')
    expect(balanceOf(0)).toBe('settled')
    expect(balanceOf(0.001)).toBe('settled')
    expect(balanceOf(-5)).toBe('refund')
  })

  it('caps a new payment at what is left, in exact cents', () => {
    expect(maxPaymentAmount({ total: 100, paid: 40 })).toBe(60)
    expect(maxPaymentAmount({ total: 0.3, paid: 0.1 })).toBe(0.2)
    expect(maxPaymentAmount({ total: 50, paid: 50 })).toBe(0)
    expect(maxPaymentAmount({ total: 50, paid: 80 })).toBe(0)
  })

  it('lets an edited payment use its own amount back', () => {
    expect(maxPaymentAmount({ total: 100, paid: 100 }, 30)).toBe(30)
    expect(maxPaymentAmount({ total: 100, paid: 40 }, 30)).toBe(90)
    // Refund due: the payment may stay as it is, never grow.
    expect(maxPaymentAmount({ total: 50, paid: 80 }, 30)).toBe(30)
  })

  it('isPaymentAllowed: never above the total, lowering always allowed', () => {
    const base = { total: 100, paid: 40, previousAmount: 0 }
    expect(isPaymentAllowed({ ...base, nextAmount: 60 })).toBe(true)
    expect(isPaymentAllowed({ ...base, nextAmount: 60.01 })).toBe(false)
    const refund = { total: 50, paid: 80, previousAmount: 30 }
    expect(isPaymentAllowed({ ...refund, nextAmount: 10 })).toBe(true)
    expect(isPaymentAllowed({ ...refund, nextAmount: 0 })).toBe(true)
    expect(isPaymentAllowed({ ...refund, nextAmount: 31 })).toBe(false)
  })
})

describe('works schemas', () => {
  it('accepts a work with a 2-decimal total', () => {
    const body = { patientId: 'p1', doctorId: 'd1', workCategoryId: 'c1', total: 120.5 }
    expect(createWorkBodySchema.parse(body)).toEqual(body)
  })

  it('rejects a negative / 3-decimal / string total and missing refs', () => {
    const base = { patientId: 'p1', doctorId: 'd1', workCategoryId: 'c1' }
    expect(createWorkBodySchema.safeParse({ ...base, total: -1 }).success).toBe(false)
    expect(createWorkBodySchema.safeParse({ ...base, total: 1.234 }).success).toBe(false)
    expect(createWorkBodySchema.safeParse({ ...base, total: '10' }).success).toBe(false)
    expect(createWorkBodySchema.safeParse({ total: 10 }).success).toBe(false)
  })

  it('update needs at least one field', () => {
    expect(updateWorkBodySchema.safeParse({}).success).toBe(false)
    expect(updateWorkBodySchema.safeParse({ total: 0 }).success).toBe(true)
  })

  it('a payment needs an amount above 0 and a real date; blank notes become null', () => {
    expect(createPaymentBodySchema.parse({ amount: 5, paidAt: '2026-12-01', notes: '  ' })).toEqual(
      { amount: 5, paidAt: '2026-12-01', notes: null },
    )
    expect(createPaymentBodySchema.safeParse({ amount: 0, paidAt: '2026-12-01' }).success).toBe(
      false,
    )
    expect(createPaymentBodySchema.safeParse({ amount: 5, paidAt: '01/12/2026' }).success).toBe(
      false,
    )
    expect(updatePaymentBodySchema.safeParse({}).success).toBe(false)
    expect(updatePaymentBodySchema.parse({ notes: '' })).toEqual({ notes: null })
  })

  it('list query: defaults, balance filter, blank search dropped', () => {
    expect(listWorksQuerySchema.parse({ search: ' ' })).toEqual({
      page: 1,
      limit: 20,
      sort: 'newest',
    })
    expect(listWorksQuerySchema.parse({ balance: 'refund' }).balance).toBe('refund')
    expect(listWorksQuerySchema.safeParse({ balance: 'owed' }).success).toBe(false)
  })
})

describe('works service', () => {
  it('creates a work and records the activity', async () => {
    const record = vi.fn(async () => {})
    const service = createWorksService(fakeRepository(), { record }, NOW)
    await service.create({ patientId: 'p1', doctorId: 'd1', workCategoryId: 'c1', total: 100 })
    expect(record).toHaveBeenCalledWith({
      action: 'work.create',
      entity: 'work',
      entityId: 'w1',
      meta: undefined,
    })
  })

  it('refuses unknown patient / doctor / category with 400', async () => {
    const service = createWorksService(
      fakeRepository({ missingRefs: async () => ['doctorId'] }),
      undefined,
      NOW,
    )
    expect(
      await failureOf(
        service.create({ patientId: 'p1', doctorId: 'x', workCategoryId: 'c1', total: 1 }),
      ),
    ).toEqual([400, 'VALIDATION_ERROR'])
  })

  it('404s a missing work', async () => {
    const service = createWorksService(fakeRepository(), undefined, NOW)
    expect(await failureOf(service.getById('nope'))).toEqual([404, 'WORK_NOT_FOUND'])
    expect(await failureOf(service.update('nope', { total: 1 }))).toEqual([404, 'WORK_NOT_FOUND'])
    expect(await failureOf(service.listPayments('nope', { page: 1, limit: 20 }))).toEqual([
      404,
      'WORK_NOT_FOUND',
    ])
  })

  it('keeps a work that has payments', async () => {
    const record = vi.fn(async () => {})
    const service = createWorksService(
      fakeRepository({ delete: async () => 'has-payments' }),
      { record },
      NOW,
    )
    expect(await failureOf(service.remove('w1'))).toEqual([409, 'WORK_HAS_PAYMENTS'])
    expect(record).not.toHaveBeenCalled()
  })

  it('accepts a payment up to what is left, refuses one above it', async () => {
    const service = createWorksService(fakeRepository(), undefined, NOW)
    await expect(
      service.createPayment('w1', { amount: 60, paidAt: '2026-12-23', notes: null }),
    ).resolves.toMatchObject({ work: { id: 'w1' } })
    expect(
      await failureOf(
        service.createPayment('w1', { amount: 60.01, paidAt: '2026-12-23', notes: null }),
      ),
    ).toEqual([409, 'PAYMENT_EXCEEDS_REMAINING'])
  })

  it('refuses any new payment on a settled or refund work', async () => {
    const service = createWorksService(
      fakeRepository({ writePayment: ledgerWrite({ total: 50, paid: 80 }) }),
      undefined,
      NOW,
    )
    expect(
      await failureOf(service.createPayment('w1', { amount: 1, paidAt: '2026-12-01', notes: null })),
    ).toEqual([409, 'PAYMENT_EXCEEDS_REMAINING'])
    // …but lowering or deleting an existing payment settles the refund.
    await expect(service.updatePayment('w1', 'pay1', { amount: 10 })).resolves.toBeTruthy()
    await expect(service.removePayment('w1', 'pay1')).resolves.toMatchObject({ payment: null })
  })

  it('refuses a payment dated after today, before touching the database', async () => {
    const writePayment = ledgerWrite({ total: 100, paid: 0 })
    const service = createWorksService(fakeRepository({ writePayment }), undefined, NOW)
    expect(
      await failureOf(service.createPayment('w1', { amount: 1, paidAt: '2026-12-24', notes: null })),
    ).toEqual([400, 'VALIDATION_ERROR'])
    expect(await failureOf(service.updatePayment('w1', 'pay1', { paidAt: '2027-01-01' }))).toEqual(
      [400, 'VALIDATION_ERROR'],
    )
    expect(writePayment).not.toHaveBeenCalled()
  })

  it('maps missing work / payment to 404', async () => {
    const service = createWorksService(
      fakeRepository({
        writePayment: async (workId) =>
          workId === 'w1' ? { status: 'payment-not-found' } : { status: 'work-not-found' },
      }),
      undefined,
      NOW,
    )
    expect(await failureOf(service.removePayment('w1', 'nope'))).toEqual([
      404,
      'PAYMENT_NOT_FOUND',
    ])
    expect(await failureOf(service.removePayment('nope', 'pay1'))).toEqual([404, 'WORK_NOT_FOUND'])
  })

  it('records payment activity with the work id only (no amounts)', async () => {
    const record = vi.fn(async () => {})
    const service = createWorksService(fakeRepository(), { record }, NOW)
    await service.removePayment('w1', 'pay1')
    expect(record).toHaveBeenCalledWith({
      action: 'payment.delete',
      entity: 'payment',
      entityId: 'pay1',
      meta: { workId: 'w1' },
    })
  })
})
