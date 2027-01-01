import { describe, expect, it, vi } from 'vitest'

import {
  balanceOf,
  itemsTotal,
  maxPaymentAmount,
  maxRefundAmount,
  paymentChangeRefusal,
  totalAboveRefunded,
} from '../../../shared/src/works.js'
import { AppError } from '../../src/errors/app-error.js'
import type { WorksRepository } from '../../src/modules/works/works.repository.js'
import {
  createPaymentBodySchema,
  createWorkBodySchema,
  listWorksQuerySchema,
  updatePaymentBodySchema,
  updateWorkBodySchema,
} from '../../src/modules/works/works.schema.js'
import { createWorksService, refusePaymentWrite } from '../../src/modules/works/works.service.js'
import type { PaymentType, Work } from '../../src/modules/works/works.types.js'

const work: Work = {
  id: 'w1',
  total: 100,
  paid: 40,
  remaining: 60,
  balance: 'due',
  paymentCount: 1,
  appointmentCount: 0,
  patientId: 'p1',
  doctorId: 'd1',
  patient: { id: 'p1', fullName: 'Lina Haddad', fileNumber: 'F-1' },
  doctor: { id: 'd1', name: 'Dr. Sami' },
  items: [
    {
      id: 'i1',
      workCategoryId: 'c1',
      workCategory: { id: 'c1', name: 'Filling' },
      price: 100,
      quantity: 1,
      amount: 100,
      chartType: null,
      teeth: [],
      addedOn: '2026-12-20',
    },
  ],
  createdAt: 'x',
  updatedAt: 'x',
}

/**
 * Runs the service's rules against a fixed ledger, like the real repository does: what is paid
 * came in on 1 December, and an existing row (edit/delete) is 30 of `existingType`.
 */
function ruleWrite(totals: { total: number; paid: number }, existingType: PaymentType = 'PAYMENT') {
  return vi.fn<WorksRepository['writePayment']>(async (_workId, write, refuse) => {
    const previous =
      write.kind === 'create'
        ? null
        : { id: write.paymentId, type: existingType, cents: 3000, day: '2026-12-01' }
    const paidRow = {
      id: 'paid',
      type: 'PAYMENT' as const,
      cents: totals.paid * 100,
      day: '2026-12-01',
    }
    const reason = refuse(write, {
      totalCents: totals.total * 100,
      paidCents: totals.paid * 100,
      payments: [...(totals.paid > 0 ? [paidRow] : []), ...(previous ? [previous] : [])],
      previous,
    })
    if (reason) return { status: 'refused', reason }
    return { status: 'ok', payment: null, work }
  })
}

function fakeRepository(overrides: Partial<WorksRepository> = {}): WorksRepository {
  return {
    findPage: async () => ({ items: [], total: 0 }),
    findById: async (id) => (id === 'w1' ? work : null),
    checkRefs: async () => ({
      missing: [],
      inactiveDoctor: false,
      inactiveCategoryIds: [],
    }),
    create: async () => work,
    update: async (id) => (id === 'w1' ? work : 'not-found'),
    delete: async () => ({ payments: [], appointmentIds: [] }),
    findPaymentsPage: async (workId) => (workId === 'w1' ? { items: [], total: 0 } : null),
    findTimeline: async () => null,
    findToothHistory: async () => ({ items: [], total: 0 }),
    findPatientTeeth: async (patientId) => ({ patientId, teeth: [], treatments: {} }),
    writePayment: ruleWrite({ total: 100, paid: 40 }),
    ...overrides,
  }
}

const NOW = () => new Date(2026, 11, 23, 10, 0)
const pay = (amount: number, paidAt = '2026-12-23') =>
  ({ type: 'PAYMENT', amount, paidAt, notes: null }) as const
const refund = (amount: number, paidAt = '2026-12-23') =>
  ({ type: 'REFUND', amount, paidAt, notes: null }) as const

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
    expect(maxPaymentAmount({ total: 50, paid: 80 }, 30)).toBe(30)
  })

  it('caps a refund at what was paid above the total', () => {
    expect(maxRefundAmount({ total: 50, paid: 80 })).toBe(30)
    expect(maxRefundAmount({ total: 50.1, paid: 80.3 })).toBe(30.2)
    expect(maxRefundAmount({ total: 50, paid: 50 })).toBe(0)
    expect(maxRefundAmount({ total: 100, paid: 40 })).toBe(0)
    // Editing an existing refund of 10 while 30 more is still overpaid.
    expect(maxRefundAmount({ total: 50, paid: 80 }, 10)).toBe(40)
  })

  it('payments: never above the total; lowering never below what was refunded', () => {
    const due = { total: 100, paid: 40, type: 'PAYMENT' as const, refunded: 0 }
    expect(paymentChangeRefusal({ ...due, previousAmount: 0, nextAmount: 60 })).toBeNull()
    expect(paymentChangeRefusal({ ...due, previousAmount: 0, nextAmount: 60.01 })).toBe(
      'exceeds-remaining',
    )
    // Refund due: an existing payment may stay or shrink, never grow.
    const over = { total: 50, paid: 80, type: 'PAYMENT' as const, refunded: 0 }
    expect(paymentChangeRefusal({ ...over, previousAmount: 30, nextAmount: 10 })).toBeNull()
    expect(paymentChangeRefusal({ ...over, previousAmount: 30, nextAmount: 31 })).toBe(
      'exceeds-remaining',
    )
    // 80 paid − 70 refunded = 10 net: deleting a 30 payment would leave −20.
    const refunded = { total: 0, paid: 10, type: 'PAYMENT' as const, refunded: 70 }
    expect(paymentChangeRefusal({ ...refunded, previousAmount: 30, nextAmount: 0 })).toBe(
      'below-refunded',
    )
    expect(paymentChangeRefusal({ ...refunded, previousAmount: 30, nextAmount: 20 })).toBeNull()
    // Total 100, paid 150, 50 refunded (settled): lowering the 150 to 110 would leave 40 owed
    // although 50 was given back — refused; once the refund is gone it is a plain correction.
    const settled = { total: 100, paid: 100, type: 'PAYMENT' as const, refunded: 50 }
    expect(paymentChangeRefusal({ ...settled, previousAmount: 150, nextAmount: 110 })).toBe(
      'below-refunded',
    )
    expect(paymentChangeRefusal({ ...settled, previousAmount: 150, nextAmount: 150 })).toBeNull()
    const plain = { total: 100, paid: 150, type: 'PAYMENT' as const, refunded: 0 }
    expect(paymentChangeRefusal({ ...plain, previousAmount: 150, nextAmount: 110 })).toBeNull()
  })

  it('refunds: only what was overpaid; lowering or deleting one is always fine', () => {
    const over = { total: 50, paid: 80, type: 'REFUND' as const, refunded: 0 }
    expect(paymentChangeRefusal({ ...over, previousAmount: 0, nextAmount: 30 })).toBeNull()
    expect(paymentChangeRefusal({ ...over, previousAmount: 0, nextAmount: 30.01 })).toBe(
      'exceeds-refund-due',
    )
    const due = { total: 100, paid: 40, type: 'REFUND' as const, refunded: 30 }
    expect(paymentChangeRefusal({ ...due, previousAmount: 0, nextAmount: 1 })).toBe(
      'exceeds-refund-due',
    )
    expect(paymentChangeRefusal({ ...due, previousAmount: 30, nextAmount: 0 })).toBeNull()
  })
})

describe('works schemas', () => {
  const item = (workCategoryId: string, price: number, quantity = 1) => ({
    workCategoryId,
    price,
    quantity,
  })
  const base = { patientId: 'p1', doctorId: 'd1' }

  it('accepts a work with several items at 2-decimal prices', () => {
    const body = { ...base, items: [item('c1', 120.5), item('c2', 30, 3)] }
    expect(createWorkBodySchema.parse(body)).toEqual(body)
  })

  it('rejects bad prices / quantities, no items, repeated categories and a sent total', () => {
    const bad = (items: unknown) => createWorkBodySchema.safeParse({ ...base, items }).success
    expect(bad([item('c1', -1)])).toBe(false)
    expect(bad([item('c1', 1.234)])).toBe(false)
    expect(bad([{ workCategoryId: 'c1', price: '10', quantity: 1 }])).toBe(false)
    expect(bad([item('c1', 10, 0)])).toBe(false)
    expect(bad([item('c1', 10, 1.5)])).toBe(false)
    expect(bad([item('c1', 10, 101)])).toBe(false)
    expect(bad([])).toBe(false)
    expect(bad([item('c1', 10), item('c1', 5)])).toBe(false)
    expect(bad(Array.from({ length: 21 }, (_, i) => item(`c${i}`, 1)))).toBe(false)
    expect(bad([item('c1', 9_999_999_999, 2)])).toBe(false)
    // The total is derived: an object without items is refused, a sent total is ignored.
    expect(createWorkBodySchema.safeParse({ ...base, total: 10 }).success).toBe(false)
    expect(createWorkBodySchema.parse({ ...base, items: [item('c1', 1)], total: 99 })).toEqual({
      ...base,
      items: [item('c1', 1)],
    })
  })

  it('sums price × quantity in whole cents', () => {
    expect(itemsTotal([item('c1', 0.1, 3), item('c2', 0.2)])).toBe(0.5)
    expect(itemsTotal([item('c1', 30.5, 2), item('c2', 100)])).toBe(161)
  })

  it('update needs at least one field', () => {
    expect(updateWorkBodySchema.safeParse({}).success).toBe(false)
    expect(updateWorkBodySchema.safeParse({ items: [item('c1', 0)] }).success).toBe(true)
    // The appointment the edit is made from is not a change on its own.
    expect(updateWorkBodySchema.safeParse({ appointmentId: 'a1' }).success).toBe(false)
    expect(
      updateWorkBodySchema.safeParse({ appointmentId: 'a1', items: [item('c1', 0)] }).success,
    ).toBe(true)
  })

  it('a total may not rise above what stays paid while the work has refunds', () => {
    // Paid 150, refunded 50 → 100 stays paid, total 100 (settled).
    const base = { total: 100, paid: 100, refunded: 50 }
    expect(totalAboveRefunded({ ...base, nextTotal: 150 })).toBe(true)
    // Lowering, keeping, or rising while still covered by what stays paid is fine.
    expect(totalAboveRefunded({ ...base, nextTotal: 80 })).toBe(false)
    expect(totalAboveRefunded({ ...base, nextTotal: 100 })).toBe(false)
    expect(totalAboveRefunded({ total: 80, paid: 100, refunded: 10, nextTotal: 100 })).toBe(false)
    // Without refunds, a higher total just leaves money to pay.
    expect(totalAboveRefunded({ ...base, refunded: 0, nextTotal: 150 })).toBe(false)
  })

  it('a payment defaults to PAYMENT, needs an amount above 0 and a real date', () => {
    expect(createPaymentBodySchema.parse({ amount: 5, paidAt: '2026-12-01', notes: '  ' })).toEqual(
      { type: 'PAYMENT', amount: 5, paidAt: '2026-12-01', notes: null },
    )
    expect(
      createPaymentBodySchema.parse({ type: 'REFUND', amount: 5, paidAt: '2026-12-01' }),
    ).toEqual({ type: 'REFUND', amount: 5, paidAt: '2026-12-01', notes: null })
    expect(
      createPaymentBodySchema.safeParse({ type: 'GIFT', amount: 5, paidAt: '2026-12-01' }).success,
    ).toBe(false)
    expect(createPaymentBodySchema.safeParse({ amount: 0, paidAt: '2026-12-01' }).success).toBe(
      false,
    )
    expect(createPaymentBodySchema.safeParse({ amount: 5, paidAt: '01/12/2026' }).success).toBe(
      false,
    )
  })

  it('a payment update needs a field, clears blank notes and ignores the type', () => {
    expect(updatePaymentBodySchema.safeParse({}).success).toBe(false)
    expect(updatePaymentBodySchema.parse({ notes: '' })).toEqual({ notes: null })
    expect(updatePaymentBodySchema.parse({ amount: 3, type: 'REFUND' })).toEqual({ amount: 3 })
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
    await service.create({
      patientId: 'p1',
      doctorId: 'd1',
      items: [{ workCategoryId: 'c1', price: 100, quantity: 1 }],
    })
    expect(record).toHaveBeenCalledWith({ action: 'work.create', entity: 'work', entityId: 'w1' })
  })

  it('refuses unknown patient / doctor / category with 400', async () => {
    const service = createWorksService(
      fakeRepository({
        checkRefs: async () => ({
          missing: ['doctorId'],
          inactiveDoctor: false,
          inactiveCategoryIds: [],
        }),
      }),
      undefined,
      NOW,
    )
    expect(
      await failureOf(
        service.create({
          patientId: 'p1',
          doctorId: 'x',
          items: [{ workCategoryId: 'c1', price: 1, quantity: 1 }],
        }),
      ),
    ).toEqual([400, 'VALIDATION_ERROR'])
  })

  it('refuses a newly chosen inactive doctor or category; what the work has may stay', async () => {
    // Deactivated: doctor d1 and categories c1 (both on work w1) and c9.
    const inactive = new Set(['c1', 'c9'])
    const findById = vi.fn(async (id: string) => (id === 'w1' ? work : null))
    const service = createWorksService(
      fakeRepository({
        findById,
        checkRefs: async (refs) => ({
          missing: [],
          inactiveDoctor: refs.doctorId === 'd1',
          inactiveCategoryIds: (refs.workCategoryIds ?? []).filter((id) => inactive.has(id)),
        }),
      }),
      undefined,
      NOW,
    )
    const item = (workCategoryId: string) => ({ workCategoryId, price: 1, quantity: 1 })
    expect(
      await failureOf(service.create({ patientId: 'p1', doctorId: 'd2', items: [item('c9')] })),
    ).toEqual([400, 'VALIDATION_ERROR'])
    expect(
      await failureOf(service.create({ patientId: 'p1', doctorId: 'd1', items: [item('c2')] })),
    ).toEqual([400, 'VALIDATION_ERROR'])
    expect(await failureOf(service.update('w1', { items: [item('c1'), item('c9')] }))).toEqual([
      400,
      'VALIDATION_ERROR',
    ])
    // The work's own doctor (d1) and category (c1) may stay.
    expect(await failureOf(service.update('w1', { doctorId: 'd1', items: [item('c1')] }))).toBe(
      null,
    )
    // Nothing inactive sent and no saved teeth that matter: the work isn't read first.
    findById.mockClear()
    await service.update('w1', { doctorId: 'd2', items: [{ ...item('c2'), teeth: [] }] })
    expect(findById).not.toHaveBeenCalled()
  })

  it('refuses a doctor deactivated after the check, seen under the write lock (400)', async () => {
    const service = createWorksService(
      fakeRepository({
        create: async () => 'doctor-inactive',
        update: async () => 'doctor-inactive',
      }),
      undefined,
      NOW,
    )
    const items = [{ workCategoryId: 'c1', price: 1, quantity: 1 }]
    expect(await failureOf(service.create({ patientId: 'p1', doctorId: 'd2', items }))).toEqual([
      400,
      'VALIDATION_ERROR',
    ])
    expect(await failureOf(service.update('w1', { doctorId: 'd2' }))).toEqual([
      400,
      'VALIDATION_ERROR',
    ])
  })

  it('refuses an inactive patient, seen under the write lock (400)', async () => {
    const service = createWorksService(
      fakeRepository({
        create: async () => 'patient-inactive',
        update: async () => 'patient-inactive',
      }),
      undefined,
      NOW,
    )
    const items = [{ workCategoryId: 'c1', price: 1, quantity: 1 }]
    expect(await failureOf(service.create({ patientId: 'p9', doctorId: 'd1', items }))).toEqual([
      400,
      'VALIDATION_ERROR',
    ])
    expect(await failureOf(service.update('w1', { patientId: 'p9' }))).toEqual([
      400,
      'VALIDATION_ERROR',
    ])
  })

  it('refuses raising the total of a refunded work above what stays paid (409)', async () => {
    const service = createWorksService(
      fakeRepository({ update: async () => 'total-above-refunded' }),
      undefined,
      NOW,
    )
    const items = [{ workCategoryId: 'c1', price: 150, quantity: 1 }]
    expect(await failureOf(service.update('w1', { items }))).toEqual([
      409,
      'WORK_TOTAL_ABOVE_REFUNDED',
    ])
  })

  it('dates new items on the appointment the edit is made from (400 when not linked)', async () => {
    const update = vi.fn<WorksRepository['update']>(async () => work)
    const service = createWorksService(fakeRepository({ update }), undefined, NOW)
    const items = [{ workCategoryId: 'c1', price: 100, quantity: 1 }]
    await service.update('w1', { items, appointmentId: 'a1' })
    expect(update.mock.calls[0]![2]).toEqual({ appointmentId: 'a1' })
    // The appointment id is not written as a work field.
    expect(update.mock.calls[0]![1]).not.toHaveProperty('appointmentId')

    const unlinked = createWorksService(
      fakeRepository({ update: async () => 'not-in-appointment' }),
      undefined,
      NOW,
    )
    expect(await failureOf(unlinked.update('w1', { items, appointmentId: 'a9' }))).toEqual([
      400,
      'VALIDATION_ERROR',
    ])
  })

  it('404s a missing work', async () => {
    const service = createWorksService(fakeRepository(), undefined, NOW)
    expect(await failureOf(service.getById('nope'))).toEqual([404, 'WORK_NOT_FOUND'])
    expect(await failureOf(service.update('nope', { doctorId: 'd1' }))).toEqual([
      404,
      'WORK_NOT_FOUND',
    ])
    expect(await failureOf(service.listPayments('nope', { page: 1, limit: 20 }))).toEqual([
      404,
      'WORK_NOT_FOUND',
    ])
  })

  it('keeps the patient and doctor of a work that is in appointments (409)', async () => {
    const service = createWorksService(
      fakeRepository({ update: async () => 'has-visits' }),
      undefined,
      NOW,
    )
    expect(await failureOf(service.update('w1', { doctorId: 'd2' }))).toEqual([
      409,
      'WORK_HAS_VISITS',
    ])
  })

  it('keeps a paid work with its patient (409)', async () => {
    const service = createWorksService(
      fakeRepository({ update: async () => 'has-payments' }),
      undefined,
      NOW,
    )
    expect(await failureOf(service.update('w1', { patientId: 'p2' }))).toEqual([
      409,
      'WORK_HAS_PAYMENTS',
    ])
  })

  it('deletes a work with its payments and links, logging each (ids and types only)', async () => {
    const record = vi.fn(async (_entry: unknown) => {})
    const del = vi.fn<WorksRepository['delete']>(async () => ({
      payments: [
        { id: 'p1', type: 'PAYMENT' },
        { id: 'p2', type: 'REFUND' },
      ],
      appointmentIds: ['a1', 'a2'],
    }))
    const service = createWorksService(fakeRepository({ delete: del }), { record }, NOW)
    await service.remove('w1', { payments: 2, cents: 2000 })
    expect(del).toHaveBeenCalledWith('w1', { payments: 2, cents: 2000 })
    expect(record.mock.calls.map(([entry]) => entry)).toEqual([
      expect.objectContaining({
        action: 'payment.delete',
        entityId: 'p1',
        meta: { workId: 'w1', type: 'PAYMENT', reason: 'work-deleted' },
      }),
      expect.objectContaining({ action: 'payment.delete', entityId: 'p2' }),
      expect.objectContaining({
        action: 'visit.delete',
        entityId: 'a1',
        meta: { workId: 'w1', reason: 'work-deleted' },
      }),
      expect.objectContaining({ action: 'visit.delete', entityId: 'a2' }),
      expect.objectContaining({
        action: 'work.delete',
        entityId: 'w1',
        meta: { payments: 2, appointments: 2 },
      }),
    ])
  })

  it('refuses the delete when the payments changed since they were shown (409)', async () => {
    const record = vi.fn(async () => {})
    const service = createWorksService(
      fakeRepository({ delete: async () => 'payments-changed' }),
      { record },
      NOW,
    )
    expect(await failureOf(service.remove('w1', { payments: 0, cents: 0 }))).toEqual([
      409,
      'WORK_PAYMENTS_CHANGED',
    ])
    expect(record).not.toHaveBeenCalled()
  })

  it('dates new items on the clinic day for direct creates and edits', async () => {
    const create = vi.fn<WorksRepository['create']>(async () => work)
    const update = vi.fn<WorksRepository['update']>(async () => work)
    const service = createWorksService(fakeRepository({ create, update }), undefined, NOW)
    const items = [{ workCategoryId: 'c1', price: 100, quantity: 1 }]
    await service.create({ patientId: 'p1', doctorId: 'd1', items })
    await service.update('w1', { items })
    expect(create.mock.calls[0]![1]).toBe('2026-12-23')
    expect(update.mock.calls[0]![2]).toBe('2026-12-23')
  })

  it('accepts a payment up to what is left, refuses one above it', async () => {
    const service = createWorksService(fakeRepository(), undefined, NOW)
    await expect(service.createPayment('w1', pay(60))).resolves.toMatchObject({
      work: { id: 'w1' },
    })
    expect(await failureOf(service.createPayment('w1', pay(60.01)))).toEqual([
      409,
      'PAYMENT_EXCEEDS_REMAINING',
    ])
  })

  it('refunds only what was overpaid, and none while money is still due', async () => {
    const overpaid = createWorksService(
      fakeRepository({ writePayment: ruleWrite({ total: 50, paid: 80 }) }),
      undefined,
      NOW,
    )
    await expect(overpaid.createPayment('w1', refund(30))).resolves.toBeTruthy()
    expect(await failureOf(overpaid.createPayment('w1', refund(31)))).toEqual([
      409,
      'REFUND_EXCEEDS_DUE',
    ])
    expect(await failureOf(overpaid.createPayment('w1', pay(1)))).toEqual([
      409,
      'PAYMENT_EXCEEDS_REMAINING',
    ])

    const due = createWorksService(fakeRepository(), undefined, NOW)
    expect(await failureOf(due.createPayment('w1', refund(1)))).toEqual([409, 'REFUND_EXCEEDS_DUE'])
  })

  it("won't let a payment drop below what was already refunded", async () => {
    const service = createWorksService(
      fakeRepository({ writePayment: ruleWrite({ total: 0, paid: 10 }) }),
      undefined,
      NOW,
    )
    expect(await failureOf(service.removePayment('w1', 'pay1'))).toEqual([
      409,
      'PAYMENT_BELOW_REFUNDED',
    ])
  })

  it("a refund can't be dated before the work's first payment, nor that payment moved after it", () => {
    const payment = { id: 'p1', type: 'PAYMENT' as const, cents: 8000, day: '2026-12-10' }
    const refundRow = { id: 'r1', type: 'REFUND' as const, cents: 1000, day: '2026-12-12' }
    const ledger = { totalCents: 5000, paidCents: 7000, payments: [payment, refundRow] }
    const newRefund = (paidAt: string) =>
      refusePaymentWrite(
        { kind: 'create', input: { type: 'REFUND', amount: 5, paidAt, notes: null } },
        { ...ledger, previous: null },
      )
    expect(newRefund('2026-12-09')).toBe('refund-before-payment')
    expect(newRefund('2026-12-10')).toBeNull()

    const movePayment = (paidAt: string) =>
      refusePaymentWrite(
        { kind: 'update', paymentId: 'p1', input: { paidAt } },
        { ...ledger, previous: payment },
      )
    expect(movePayment('2026-12-13')).toBe('refund-before-payment')
    expect(movePayment('2026-12-11')).toBeNull()
    // The amount rule comes first: deleting the only payment leaves the refund unpaid for.
    expect(
      refusePaymentWrite({ kind: 'delete', paymentId: 'p1' }, { ...ledger, previous: payment }),
    ).toBe('below-refunded')
  })

  it('lowering or deleting a refund is always allowed', async () => {
    const service = createWorksService(
      fakeRepository({ writePayment: ruleWrite({ total: 50, paid: 50 }, 'REFUND') }),
      undefined,
      NOW,
    )
    await expect(service.updatePayment('w1', 'r1', { amount: 10 })).resolves.toBeTruthy()
    await expect(service.removePayment('w1', 'r1')).resolves.toMatchObject({ payment: null })
  })

  it('refuses a date after today, before touching the database', async () => {
    const writePayment = ruleWrite({ total: 100, paid: 0 })
    const service = createWorksService(fakeRepository({ writePayment }), undefined, NOW)
    expect(await failureOf(service.createPayment('w1', pay(1, '2026-12-24')))).toEqual([
      400,
      'VALIDATION_ERROR',
    ])
    expect(await failureOf(service.updatePayment('w1', 'pay1', { paidAt: '2027-01-01' }))).toEqual([
      400,
      'VALIDATION_ERROR',
    ])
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
    expect(await failureOf(service.removePayment('w1', 'nope'))).toEqual([404, 'PAYMENT_NOT_FOUND'])
    expect(await failureOf(service.removePayment('nope', 'pay1'))).toEqual([404, 'WORK_NOT_FOUND'])
  })

  it('records payment activity with the work id and type only (no amounts)', async () => {
    const record = vi.fn(async () => {})
    const service = createWorksService(
      fakeRepository({
        writePayment: async () => ({
          status: 'ok',
          payment: {
            id: 'r9',
            workId: 'w1',
            type: 'REFUND',
            amount: 5,
            paidAt: '2026-12-23',
            notes: null,
            createdAt: 'x',
            updatedAt: 'x',
          },
          work,
        }),
      }),
      { record },
      NOW,
    )
    await service.createPayment('w1', refund(5))
    expect(record).toHaveBeenCalledWith({
      action: 'payment.create',
      entity: 'payment',
      entityId: 'r9',
      meta: { workId: 'w1', type: 'REFUND' },
    })
  })
})
