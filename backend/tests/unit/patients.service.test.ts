import { describe, expect, it, vi } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import {
  type PatientsRepository,
  patientsWhere,
} from '../../src/modules/patients/patients.repository.js'
import {
  listPatientsQuerySchema,
  listPatientVisitsQuerySchema,
  patientFieldsSchema,
  updatePatientBodySchema,
} from '../../src/modules/patients/patients.schema.js'
import {
  buildVisitSummary,
  createPatientsService,
} from '../../src/modules/patients/patients.service.js'
import type { Patient } from '../../src/modules/patients/patients.types.js'

const patient: Patient = {
  id: 'p1',
  fullName: 'Lina Haddad',
  fileNumber: 'F-001',
  phone: null,
  motherName: null,
  dateOfBirth: '1990-04-02',
  bloodType: 'O_POSITIVE',
  isActive: true,
  createdAt: 'x',
  updatedAt: 'x',
}

const noStats = { byStatus: {}, firstCompleted: null, lastCompleted: null, nextPending: null }

function fakeRepository(overrides: Partial<PatientsRepository> = {}): PatientsRepository {
  return {
    findPage: async () => ({ items: [], total: 0 }),
    findById: async (id) => (id === 'p1' ? patient : null),
    visitStats: async () => noStats,
    balance: async () => ({ due: 0, refund: 0 }),
    findVisitsPage: async () => ({ items: [], total: 0 }),
    update: async (id, input) => (id === 'p1' ? { ...patient, ...input } : null),
    delete: async (id) =>
      id === 'p1'
        ? {
            workIds: ['w1', 'w2'],
            payments: [{ id: 'pay1', workId: 'w1', type: 'PAYMENT' }],
            appointmentIds: ['a1'],
          }
        : null,
    ...overrides,
  }
}

const errorOf = async (promise: Promise<unknown>) => {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof AppError ? [error.status, error.code] : error
  }
}

describe('listPatientsQuerySchema', () => {
  it('defaults page, limit, sort and status (active patients)', () => {
    expect(listPatientsQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
      sort: 'name',
      status: 'active',
    })
  })

  it('coerces paging, trims lookups and drops blank ones', () => {
    expect(
      listPatientsQuerySchema.parse({
        page: '3',
        limit: '50',
        fullName: '  ali  ',
        motherName: '   ',
        phone: '',
      }),
    ).toEqual({ page: 3, limit: 50, sort: 'name', status: 'active', fullName: 'ali' })
    expect(listPatientsQuerySchema.safeParse({ limit: '500' }).success).toBe(false)
  })

  it('date of birth must be a YYYY-MM-DD day', () => {
    expect(listPatientsQuerySchema.parse({ dateOfBirth: '1990-04-02' }).dateOfBirth).toBe(
      '1990-04-02',
    )
    expect(listPatientsQuerySchema.safeParse({ dateOfBirth: '02/04/1990' }).success).toBe(false)
  })

  it('ignores the removed filters', () => {
    expect(listPatientsQuerySchema.parse({ bloodType: 'A_POSITIVE', q: 'x' })).toEqual({
      page: 1,
      limit: 20,
      sort: 'name',
      status: 'active',
    })
  })

  it('visits query only accepts known statuses', () => {
    expect(listPatientVisitsQuerySchema.parse({ status: 'MISSED' }).sort).toBe('newest')
    expect(listPatientVisitsQuerySchema.safeParse({ status: 'DONE' }).success).toBe(false)
  })
})

describe('patientsWhere', () => {
  const ci = (value: string) => ({ contains: value, mode: 'insensitive' })

  it('is empty without lookups', () => {
    expect(patientsWhere({})).toEqual({})
  })

  it('ANDs every given field; names match word by word', () => {
    expect(
      patientsWhere({
        fullName: 'Ali  Sweid',
        motherName: 'huda',
        phone: '0991',
        dateOfBirth: '1990-04-02',
      }),
    ).toEqual({
      AND: [
        { fullName: ci('Ali') },
        { fullName: ci('Sweid') },
        { motherName: ci('huda') },
        { phone: ci('0991') },
        { dateOfBirth: new Date('1990-04-02T00:00:00.000Z') },
      ],
    })
  })

  it('uses only the fields that are given', () => {
    expect(patientsWhere({ phone: '234' })).toEqual({ AND: [{ phone: ci('234') }] })
  })

  it('lists active patients by default; the status filter picks inactive ones or all', () => {
    const where = (query: Record<string, string>) =>
      patientsWhere(listPatientsQuerySchema.parse(query))
    expect(where({})).toEqual({ AND: [{ isActive: true }] })
    expect(where({ status: 'inactive' })).toEqual({ AND: [{ isActive: false }] })
    expect(where({ status: 'all' })).toEqual({})
    expect(listPatientsQuerySchema.safeParse({ status: 'gone' }).success).toBe(false)
  })
})

describe('buildVisitSummary', () => {
  it('zero-fills statuses and totals them', () => {
    const summary = buildVisitSummary({
      byStatus: { COMPLETED: 3, MISSED: 1 },
      firstCompleted: '2025-01-10',
      lastCompleted: '2026-11-02',
      nextPending: '2027-01-05',
    })
    expect(summary).toEqual({
      total: 4,
      byStatus: { PENDING: 0, COMPLETED: 3, CANCELLED: 0, MISSED: 1 },
      firstVisit: '2025-01-10',
      lastVisit: '2026-11-02',
      nextVisit: '2027-01-05',
    })
  })
})

describe('patients service', () => {
  it('list wraps rows with paging meta', async () => {
    const service = createPatientsService(
      fakeRepository({
        findPage: async () => ({
          items: [{ ...patient, visitsCount: 2, lastVisit: null, balance: { due: 0, refund: 0 } }],
          total: 41,
        }),
      }),
    )
    const result = await service.list(listPatientsQuerySchema.parse({ page: '2', limit: '20' }))
    expect(result.meta).toEqual({ page: 2, limit: 20, total: 41 })
    expect(result.data).toHaveLength(1)
  })

  it('getById returns the patient with a visit summary and balance', async () => {
    const service = createPatientsService(
      fakeRepository({
        visitStats: async () => ({ ...noStats, byStatus: { PENDING: 2 } }),
        balance: async () => ({ due: 40, refund: 15.5 }),
      }),
    )
    const details = await service.getById('p1')
    expect(details.fullName).toBe('Lina Haddad')
    expect(details.visits.total).toBe(2)
    expect(details.balance).toEqual({ due: 40, refund: 15.5 })
  })

  it('404s for a missing patient on details and visits', async () => {
    const service = createPatientsService(fakeRepository())
    expect(await errorOf(service.getById('nope'))).toEqual([404, 'PATIENT_NOT_FOUND'])
    expect(
      await errorOf(service.listVisits('nope', listPatientVisitsQuerySchema.parse({}))),
    ).toEqual([404, 'PATIENT_NOT_FOUND'])
  })

  it('listVisits passes the query through and returns paging meta', async () => {
    let seen: unknown
    const service = createPatientsService(
      fakeRepository({
        findVisitsPage: async (id, query) => {
          seen = { id, query }
          return { items: [], total: 7 }
        },
      }),
    )
    const query = listPatientVisitsQuerySchema.parse({ status: 'COMPLETED', limit: '5' })
    const result = await service.listVisits('p1', query)
    expect(seen).toEqual({ id: 'p1', query })
    expect(result.meta).toEqual({ page: 1, limit: 5, total: 7 })
  })

  it('settles past pending appointments before reading stats', async () => {
    const settle = vi.fn(async () => 0)
    const service = createPatientsService(fakeRepository(), undefined, settle)
    await service.getById('p1')
    await service.list(listPatientsQuerySchema.parse({}))
    await service.listVisits('p1', listPatientVisitsQuerySchema.parse({}))
    expect(settle).toHaveBeenCalledTimes(3)
  })

  it('corrects a patient and records the changed field names only', async () => {
    const record = vi.fn(async () => {})
    const service = createPatientsService(fakeRepository(), { record })
    const updated = await service.update('p1', { fullName: 'Lina H. Haddad' })
    expect(updated.fullName).toBe('Lina H. Haddad')
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'patient.update',
        entityId: 'p1',
        meta: { fields: ['fullName'] },
      }),
    )
  })

  it('deactivates a patient and records the new state', async () => {
    const record = vi.fn(async () => {})
    const service = createPatientsService(fakeRepository(), { record })
    expect((await service.update('p1', { isActive: false })).isActive).toBe(false)
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ meta: { fields: ['isActive'], isActive: false } }),
    )
  })

  it('update: 404 for a missing patient, 409 for a taken file number', async () => {
    const service = createPatientsService(fakeRepository())
    expect(await errorOf(service.update('nope', { fullName: 'x' }))).toEqual([
      404,
      'PATIENT_NOT_FOUND',
    ])
    const taken = createPatientsService(fakeRepository({ update: async () => 'file-number-taken' }))
    expect(await errorOf(taken.update('p1', { fileNumber: 'f-002' }))).toEqual([
      409,
      'PATIENT_FILE_NUMBER_TAKEN',
    ])
  })

  it('deletes a patient and records every removed row, ids and counts only', async () => {
    const record = vi.fn(async () => {})
    const recordMany = vi.fn(async () => {})
    const service = createPatientsService(fakeRepository(), { record, recordMany })
    await service.remove('p1')
    const reason = 'patient-deleted'
    expect(recordMany).toHaveBeenCalledWith([
      expect.objectContaining({
        action: 'payment.delete',
        entityId: 'pay1',
        meta: { workId: 'w1', type: 'PAYMENT', patientId: 'p1', reason },
      }),
      expect.objectContaining({ action: 'work.delete', entityId: 'w1' }),
      expect.objectContaining({ action: 'work.delete', entityId: 'w2' }),
      expect.objectContaining({
        action: 'appointment.delete',
        entityId: 'a1',
        meta: { patientId: 'p1', reason },
      }),
    ])
    expect(record).toHaveBeenCalledWith({
      action: 'patient.delete',
      entity: 'patient',
      entityId: 'p1',
      meta: { works: 2, payments: 1, appointments: 1 },
    })
  })

  it('remove: 404 for a missing patient, nothing recorded', async () => {
    const record = vi.fn(async () => {})
    const service = createPatientsService(fakeRepository(), { record })
    expect(await errorOf(service.remove('nope'))).toEqual([404, 'PATIENT_NOT_FOUND'])
    expect(record).not.toHaveBeenCalled()
  })
})

describe('patient fields', () => {
  it('refuses a birth date in the future, accepts today', () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const key = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const base = { fullName: 'A', fileNumber: 'F' }
    expect(patientFieldsSchema.safeParse({ ...base, dateOfBirth: key(tomorrow) }).success).toBe(
      false,
    )
    expect(patientFieldsSchema.safeParse({ ...base, dateOfBirth: key(new Date()) }).success).toBe(
      true,
    )
  })

  it('an update needs a field; blank optional fields clear, required ones cannot be blank', () => {
    expect(updatePatientBodySchema.safeParse({}).success).toBe(false)
    expect(updatePatientBodySchema.parse({ phone: '' })).toEqual({ phone: null })
    expect(updatePatientBodySchema.safeParse({ fullName: '  ' }).success).toBe(false)
    expect(updatePatientBodySchema.parse({ isActive: false })).toEqual({ isActive: false })
    expect(updatePatientBodySchema.safeParse({ isActive: 'no' }).success).toBe(false)
  })
})
