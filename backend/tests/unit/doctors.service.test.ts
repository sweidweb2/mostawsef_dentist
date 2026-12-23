import { describe, expect, it } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type { DoctorsRepository } from '../../src/modules/doctors/doctors.repository.js'
import {
  buildMonthStats,
  createDoctorsService,
  monthRange,
} from '../../src/modules/doctors/doctors.service.js'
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
    delete: async () => 'deleted',
    countAppointments: async () => [],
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
