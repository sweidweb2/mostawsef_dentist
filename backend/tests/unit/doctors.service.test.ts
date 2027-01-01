import { describe, expect, it } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type { DoctorsRepository } from '../../src/modules/doctors/doctors.repository.js'
import { createDoctorsService } from '../../src/modules/doctors/doctors.service.js'
import {
  buildMonthStats,
  buildWorkStats,
  itemDoneIn,
  monthRange,
} from '../../src/modules/doctors/doctors.stats.js'
import type { AppointmentCountRow } from '../../src/modules/doctors/doctors.types.js'

function fakeRepository(overrides: Partial<DoctorsRepository> = {}): DoctorsRepository {
  return {
    findPage: async () => ({ items: [], total: 0 }),
    create: async (input) => ({
      id: 'd1',
      ...input,
      isActive: input.isActive ?? true,
      createdAt: 'x',
      updatedAt: 'x',
    }),
    update: async () => null,
    countUpcoming: async () => null,
    deactivate: async () => null,
    delete: async () => 'deleted',
    countAppointments: async () => [],
    findWorkItems: async () => [],
    ...overrides,
  }
}

const statusOf = async (promise: Promise<unknown>) => {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof AppError ? [error.status, error.code] : error
  }
}

describe('monthRange', () => {
  it('covers the whole month with an exclusive end', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-03-01', daysInMonth: 28 })
    expect(monthRange('2028-02').daysInMonth).toBe(29)
  })

  it('rolls December over to the next year', () => {
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-01', daysInMonth: 31 })
  })
})

describe('buildMonthStats', () => {
  it('zero-fills every status and places counts on their day', () => {
    const rows: AppointmentCountRow[] = [
      { doctorId: 'd1', date: '2026-02-01', status: 'COMPLETED', count: 2 },
      { doctorId: 'd1', date: '2026-02-28', status: 'MISSED', count: 1 },
      { doctorId: 'd2', date: '2026-02-10', status: 'PENDING', count: 3 },
    ]
    const [d1, d2] = buildMonthStats(rows, 28)

    expect(d1?.doctorId).toBe('d1')
    expect(d1?.counts.COMPLETED[0]).toBe(2)
    expect(d1?.counts.MISSED[27]).toBe(1)
    expect(d1?.counts.PENDING).toEqual(Array(28).fill(0))
    expect(d1?.counts.CANCELLED).toHaveLength(28)
    expect(d2?.counts.PENDING[9]).toBe(3)
  })

  it('returns nothing for a month without appointments', () => {
    expect(buildMonthStats([], 31)).toEqual([])
  })
})

describe('doctors service', () => {
  it('stores a missing phone as null', async () => {
    const service = createDoctorsService(fakeRepository())
    await expect(service.create({ name: 'Dr. Rami' })).resolves.toMatchObject({ phone: null })
  })

  it('wraps the page with its meta', async () => {
    const service = createDoctorsService(
      fakeRepository({ findPage: async () => ({ items: [], total: 7 }) }),
    )
    await expect(service.list({ page: 2, limit: 5 })).resolves.toEqual({
      data: [],
      meta: { page: 2, limit: 5, total: 7 },
    })
  })

  it('404s when updating a missing doctor', async () => {
    const service = createDoctorsService(fakeRepository())
    expect(await statusOf(service.update('nope', { name: 'X' }))).toEqual([404, 'DOCTOR_NOT_FOUND'])
  })

  it('refuses to delete a doctor still referenced (409) and 404s a missing one', async () => {
    const inUse = createDoctorsService(fakeRepository({ delete: async () => 'in-use' }))
    expect(await statusOf(inUse.remove('d1'))).toEqual([409, 'DOCTOR_IN_USE'])

    const missing = createDoctorsService(fakeRepository({ delete: async () => 'not-found' }))
    expect(await statusOf(missing.remove('d1'))).toEqual([404, 'DOCTOR_NOT_FOUND'])
  })

  it('deactivating a doctor with upcoming appointments needs deleteUpcoming', async () => {
    const doctor = {
      id: 'd1',
      name: 'Dr',
      phone: null,
      isActive: false,
      createdAt: 'x',
      updatedAt: 'x',
    }
    const calls: Array<{ now: { date: string; time: string }; deleteUpcoming: boolean }> = []
    const repo = fakeRepository({
      countUpcoming: async () => 2,
      deactivate: async (_id, _input, now, deleteUpcoming) => {
        calls.push({ now, deleteUpcoming })
        if (!deleteUpcoming) return 'has-upcoming'
        return {
          doctor,
          deleted: [
            { id: 'a1', workIds: ['w1'] },
            { id: 'a2', workIds: [] },
          ],
        }
      },
    })
    const recorded: Array<{ action: string; entityId?: string; meta?: unknown }> = []
    const activity = {
      record: async (entry: (typeof recorded)[number]) => void recorded.push(entry),
    }
    const clock = () => new Date(2026, 11, 23, 14, 5)
    const service = createDoctorsService(repo, activity as never, undefined, clock)

    await expect(service.upcoming('d1')).resolves.toEqual({ count: 2 })
    expect(await statusOf(service.update('d1', { isActive: false }))).toEqual([
      409,
      'DOCTOR_HAS_UPCOMING',
    ])
    await expect(service.update('d1', { isActive: false, deleteUpcoming: true })).resolves.toEqual(
      doctor,
    )
    expect(calls).toEqual([
      { now: { date: '2026-12-23', time: '14:05' }, deleteUpcoming: false },
      { now: { date: '2026-12-23', time: '14:05' }, deleteUpcoming: true },
    ])
    // Each deleted appointment is in the activity log, with the works it was unlinked from.
    expect(recorded.filter((r) => r.action === 'appointment.delete')).toHaveLength(2)
    expect(recorded[0]).toMatchObject({ entityId: 'a1', meta: { unlinkedWorkIds: ['w1'] } })

    const missing = createDoctorsService(fakeRepository())
    expect(await statusOf(missing.upcoming('x'))).toEqual([404, 'DOCTOR_NOT_FOUND'])
  })

  it('queries stats for the requested month only', async () => {
    const calls: Array<[string, string]> = []
    const service = createDoctorsService(
      fakeRepository({
        countAppointments: async (from, to) => {
          calls.push([from, to])
          return []
        },
      }),
    )
    await expect(service.monthStats({ month: '2026-01' })).resolves.toEqual({
      month: '2026-01',
      daysInMonth: 31,
      data: [],
    })
    expect(calls).toEqual([['2026-01-01', '2026-02-01']])
  })
})

describe('workStats', () => {
  it("folds the doctor's items of the month per category", async () => {
    const calls: unknown[][] = []
    const filling = { id: 'c1', name: 'Filling' }
    const service = createDoctorsService(
      fakeRepository({
        findWorkItems: async (...args) => {
          calls.push(args)
          return [
            { workCategory: filling, quantity: 3, addedOn: '2026-02-03', teeth: [] },
            { workCategory: filling, quantity: 2, addedOn: '2026-02-10', teeth: [] },
          ]
        },
      }),
    )
    await expect(service.workStats('d1', { month: '2026-02' })).resolves.toEqual({
      doctorId: 'd1',
      month: '2026-02',
      data: [{ workCategoryId: 'c1', name: 'Filling', quantity: 5, works: 2 }],
    })
    // The month's days: items count on the day they were done.
    expect(calls).toEqual([['d1', '2026-02-01', '2026-03-01']])
  })

  it('404s an unknown doctor', async () => {
    const service = createDoctorsService(fakeRepository({ findWorkItems: async () => null }))
    expect(await statusOf(service.workStats('nope', { month: '2026-02' }))).toEqual([
      404,
      'DOCTOR_NOT_FOUND',
    ])
  })
})

describe('itemDoneIn / buildWorkStats', () => {
  const march = ['2026-03-01', '2026-04-01'] as const
  const april = ['2026-04-01', '2026-05-01'] as const
  const filling = { id: 'c1', name: 'Filling' }
  const crown = { id: 'c2', name: 'Crown' }

  it('counts an item without teeth on its own day only', () => {
    const item = { workCategory: filling, quantity: 3, addedOn: '2026-03-31', teeth: [] }
    expect(itemDoneIn(item, ...march)).toBe(3)
    expect(itemDoneIn(item, ...april)).toBeNull()
  })

  it('counts teeth added to an older item in the month they were added', () => {
    const item = {
      workCategory: filling,
      quantity: 5,
      addedOn: '2026-03-10',
      teeth: ['2026-03-10', '2026-03-10', '2026-04-02', '2026-04-02', '2026-04-20'],
    }
    expect(itemDoneIn(item, ...march)).toBe(2)
    expect(itemDoneIn(item, ...april)).toBe(3)
    expect(itemDoneIn(item, '2026-02-01', '2026-03-01')).toBeNull()
  })

  it("splits a quantity that isn't the teeth count so the months still add up to it", () => {
    // One bridge on three teeth, two done in March and one in April.
    const item = {
      workCategory: crown,
      quantity: 1,
      addedOn: '2026-03-10',
      teeth: ['2026-03-10', '2026-03-10', '2026-04-02'],
    }
    const months = [itemDoneIn(item, ...march), itemDoneIn(item, ...april)]
    expect(months).toEqual([1, 0])
    // Three canals on one tooth: all on its day.
    const canals = { ...item, quantity: 3, teeth: ['2026-04-02'] }
    expect([itemDoneIn(canals, ...march), itemDoneIn(canals, ...april)]).toEqual([null, 3])
  })

  it('never counts a tooth before its item', () => {
    const item = {
      workCategory: filling,
      quantity: 1,
      addedOn: '2026-04-05',
      teeth: ['2026-03-30'],
    }
    expect(itemDoneIn(item, ...march)).toBeNull()
    expect(itemDoneIn(item, ...april)).toBe(1)
  })

  it('sums per category, most done first, and counts the works', () => {
    const stats = buildWorkStats(
      [
        { workCategory: crown, quantity: 1, addedOn: '2026-03-02', teeth: [] },
        { workCategory: filling, quantity: 2, addedOn: '2026-03-02', teeth: ['2026-03-02'] },
        { workCategory: filling, quantity: 1, addedOn: '2026-03-05', teeth: [] },
        { workCategory: crown, quantity: 4, addedOn: '2026-02-02', teeth: [] },
      ],
      ...march,
    )
    expect(stats).toEqual([
      { workCategoryId: 'c1', name: 'Filling', quantity: 3, works: 2 },
      { workCategoryId: 'c2', name: 'Crown', quantity: 1, works: 1 },
    ])
  })
})
