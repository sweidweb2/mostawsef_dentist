import { describe, expect, it, vi } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type {
  LinkResult,
  VisitPlan,
  VisitsRepository,
} from '../../src/modules/visits/visits.repository.js'
import { createVisitsService } from '../../src/modules/visits/visits.service.js'
import type { Work } from '../../src/modules/works/works.types.js'

const NOW = new Date(2026, 11, 22, 10, 0) // local 2026-12-22

const work = { id: 'w1', total: 100, paid: 0, remaining: 100 } as Work

function fakeRepository(result: LinkResult) {
  const plans: VisitPlan[] = []
  const repo: VisitsRepository = {
    listWorks: async (id) => (id === 'a1' ? [work] : null),
    link: async (_id, plan) => {
      plans.push(plan)
      return result
    },
    unlink: async (_id, workId) => workId === 'w1',
  }
  return { repo, plans }
}

async function expectAppError(promise: Promise<unknown>, status: number, code?: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(AppError)
  expect((error as AppError).status).toBe(status)
  if (code) expect((error as AppError).code).toBe(code)
}

const ok: LinkResult = { status: 'ok', work, createdWork: true, paymentId: 'p1' }

describe('visits service', () => {
  it('lists the appointment works, 404 for an unknown appointment', async () => {
    const service = createVisitsService(fakeRepository(ok).repo)
    expect(await service.list('a1')).toEqual({ appointmentId: 'a1', works: [work] })
    await expectAppError(service.list('nope'), 404, 'APPOINTMENT_NOT_FOUND')
  })

  it('plans a new work or a link, and records work, payment and visit activity (ids only)', async () => {
    const record = vi.fn(async (_event: { action: string }) => {})
    const { repo, plans } = fakeRepository(ok)
    const service = createVisitsService(repo, { record }, () => NOW)
    const payment = { amount: 10, paidAt: '2026-12-22', notes: null }

    await service.create('a1', {
      newWork: { items: [{ workCategoryId: 'c1', price: 100, quantity: 1 }] },
      payment,
    })
    expect(plans[0]).toEqual({
      kind: 'new',
      work: { items: [{ workCategoryId: 'c1', price: 100, quantity: 1 }] },
      payment,
    })
    expect(record.mock.calls.map(([event]) => event.action)).toEqual([
      'work.create',
      'payment.create',
      'visit.create',
    ])

    await service.create('a1', { workId: 'w1', payment: null })
    expect(plans[1]).toEqual({ kind: 'existing', workId: 'w1', payment: null })
  })

  it('refuses a payment dated in the future before touching the database', async () => {
    const { repo, plans } = fakeRepository(ok)
    const service = createVisitsService(repo, undefined, () => NOW)
    await expectAppError(
      service.create('a1', {
        workId: 'w1',
        payment: { amount: 1, paidAt: '2026-12-23', notes: null },
      }),
      400,
    )
    expect(plans).toHaveLength(0)
  })

  it.each<[LinkResult, number, string | undefined]>([
    [{ status: 'appointment-not-found' }, 404, 'APPOINTMENT_NOT_FOUND'],
    [{ status: 'refused', reason: 'appointment-closed' }, 409, 'APPOINTMENT_CLOSED'],
    [{ status: 'refused', reason: 'too-many' }, 409, 'VISIT_LIMIT_REACHED'],
    [{ status: 'work-not-found' }, 400, undefined],
    [{ status: 'work-other-patient' }, 400, undefined],
    [{ status: 'work-other-doctor' }, 400, undefined],
    [{ status: 'already-linked' }, 409, 'VISIT_EXISTS'],
    [{ status: 'category-not-found' }, 400, undefined],
    [{ status: 'payment-refused', reason: 'exceeds-remaining' }, 409, 'PAYMENT_EXCEEDS_REMAINING'],
  ])('maps %o to HTTP %i', async (result, status, code) => {
    const service = createVisitsService(fakeRepository(result).repo)
    await expectAppError(service.create('a1', { workId: 'w1', payment: null }), status, code)
  })

  it('unlinks, 404 when the link does not exist', async () => {
    const service = createVisitsService(fakeRepository(ok).repo)
    await service.remove('a1', 'w1')
    await expectAppError(service.remove('a1', 'w2'), 404, 'VISIT_NOT_FOUND')
  })
})
