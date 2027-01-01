import { describe, expect, it, vi } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type {
  LinkResult,
  VisitPlan,
  VisitsRepository,
} from '../../src/modules/visits/visits.repository.js'
import { createVisitsService } from '../../src/modules/visits/visits.service.js'
import type { AppointmentWork } from '../../src/modules/visits/visits.types.js'

const work = { id: 'w1', total: 100, paid: 0, remaining: 100, createdHere: true } as AppointmentWork
const linked = { ...work, id: 'w2', createdHere: false }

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

const created: LinkResult = { status: 'ok', work }
const items = [{ workCategoryId: 'c1', price: 100, quantity: 1 }]

describe('visits service', () => {
  it('lists the appointment works, 404 for an unknown appointment', async () => {
    const service = createVisitsService(fakeRepository(created).repo)
    expect(await service.list('a1')).toEqual({ appointmentId: 'a1', works: [work] })
    await expectAppError(service.list('nope'), 404, 'APPOINTMENT_NOT_FOUND')
  })

  it('plans a new work (separate only when asked) and records work and visit activity', async () => {
    const record = vi.fn(async (_event: { action: string; meta?: unknown }) => {})
    const { repo, plans } = fakeRepository(created)
    const service = createVisitsService(repo, { record })

    await service.create('a1', { newWork: { items }, separate: false })
    expect(plans[0]).toEqual({ kind: 'new', work: { items }, separate: false })
    expect(record.mock.calls.map(([event]) => event.action)).toEqual([
      'work.create',
      'visit.create',
    ])

    await service.create('a1', { newWork: { items }, separate: true })
    expect(plans[1]).toEqual({ kind: 'new', work: { items }, separate: true })
    expect(record.mock.calls[2]![0].meta).toEqual({ appointmentId: 'a1', separate: true })
  })

  it('links an existing work without recording a new one', async () => {
    const record = vi.fn(async (_event: { action: string }) => {})
    const { repo, plans } = fakeRepository({ status: 'ok', work: linked })
    const service = createVisitsService(repo, { record })

    expect(await service.create('a1', { workId: 'w2', separate: false })).toEqual({ work: linked })
    expect(plans[0]).toEqual({ kind: 'existing', workId: 'w2' })
    expect(record.mock.calls.map(([event]) => event.action)).toEqual(['visit.create'])
  })

  it.each<[LinkResult, number, string | undefined]>([
    [{ status: 'appointment-not-found' }, 404, 'APPOINTMENT_NOT_FOUND'],
    [{ status: 'refused', reason: 'appointment-closed' }, 409, 'APPOINTMENT_CLOSED'],
    [{ status: 'refused', reason: 'too-many' }, 409, 'VISIT_LIMIT_REACHED'],
    [{ status: 'work-not-found' }, 400, undefined],
    [{ status: 'work-other-patient' }, 400, undefined],
    [{ status: 'work-other-doctor' }, 400, undefined],
    [{ status: 'already-linked' }, 409, 'VISIT_EXISTS'],
    [{ status: 'work-exists' }, 409, 'VISIT_WORK_EXISTS'],
    [{ status: 'category-not-found' }, 400, undefined],
    [{ status: 'teeth-refused', reason: 'duplicate' }, 400, undefined],
  ])('maps %o to HTTP %i', async (result, status, code) => {
    const service = createVisitsService(fakeRepository(result).repo)
    await expectAppError(service.create('a1', { workId: 'w1', separate: false }), status, code)
  })

  it('unlinks, 404 when the link does not exist', async () => {
    const service = createVisitsService(fakeRepository(created).repo)
    await service.remove('a1', 'w1')
    await expectAppError(service.remove('a1', 'w2'), 404, 'VISIT_NOT_FOUND')
  })

  it("unlinks on the clinic's local day (a future appointment's items come back to it)", async () => {
    const days: string[] = []
    const { repo } = fakeRepository(created)
    repo.unlink = async (_id, _workId, today) => {
      days.push(today)
      return true
    }
    const service = createVisitsService(repo, undefined, () => new Date(2026, 0, 5, 23, 30))
    await service.remove('a1', 'w1')
    expect(days).toEqual(['2026-01-05'])
  })
})
