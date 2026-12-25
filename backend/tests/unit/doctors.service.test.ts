import { describe, expect, it } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type { DoctorsRepository } from '../../src/modules/doctors/doctors.repository.js'
import { createDoctorsService } from '../../src/modules/doctors/doctors.service.js'
import {
  buildMonthStats,
  monthInstants,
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
    countWorkItems: async () => [],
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

describe('monthInstants', () => {
  it('spans the local month, rolling December over', () => {
    expect(monthInstants('2026-12')).toEqual({
      from: new Date(2026, 11, 1),
      to: new Date(2027, 0, 1),
    })
  })
})

describe('workStats', () => {
  it('returns the categories of the month for the doctor', async () => {
    const calls: unknown[][] = []
    const data = [{ workCategoryId: 'c1', name: 'Filling', quantity: 5, works: 3 }]
    const service = createDoctorsService(
      fakeRepository({
        countWorkItems: async (...args) => {
          calls.push(args)
          return data
        },
      }),
    )
    await expect(service.workStats('d1', { month: '2026-02' })).resolves.toEqual({
      doctorId: 'd1',
      month: '2026-02',
      data,
    })
    expect(calls).toEqual([['d1', new Date(2026, 1, 1), new Date(2026, 2, 1)]])
  })

  it('404s an unknown doctor', async () => {
    const service = createDoctorsService(fakeRepository({ countWorkItems: async () => null }))
    expect(await statusOf(service.workStats('nope', { month: '2026-02' }))).toEqual([
      404,
      'DOCTOR_NOT_FOUND',
    ])
  })
})
