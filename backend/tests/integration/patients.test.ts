import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { getPrisma } from '../../src/database/prisma.js'
import { loadTestConfig } from '../helpers/test-config.js'
import { canConnectToDatabase, disconnectPrisma, migrateTestDatabase } from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

const pad = (n: number) => String(n).padStart(2, '0')
const dayKey = (offsetDays: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const dbDate = (key: string) => new Date(`${key}T00:00:00.000Z`)

/**
 * Patients API against the real database: the lookup (every filled field must match), sorting and
 * paging, and what the table and the details page show (visits, last/next visit, balance).
 */
describe.skipIf(!hasDb)('patients API (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })
  let doctorId = ''
  let otherDoctorId = ''
  let categoryId = ''
  const ids: Record<'ali' | 'aliMother' | 'maya' | 'omar', string> = {
    ali: '',
    aliMother: '',
    maya: '',
    omar: '',
  }

  async function clearClinic() {
    const prisma = getPrisma()
    await prisma.visit.deleteMany()
    await prisma.payment.deleteMany()
    await prisma.appointment.deleteMany()
    await prisma.work.deleteMany()
    await prisma.patient.deleteMany()
    await prisma.doctor.deleteMany()
    await prisma.workCategory.deleteMany()
  }

  const list = (query = '') => request(app).get(`/api/v1/patients${query ? `?${query}` : ''}`)
  const namesOf = (res: request.Response) =>
    res.body.data.map((p: { fullName: string }) => p.fullName)

  const appointment = (
    patientId: string,
    date: string,
    status: string,
    [startTime, endTime] = ['09:00', '09:30'],
    byDoctor = doctorId,
  ) =>
    request(app)
      .post('/api/v1/appointments')
      .send({ patientId, doctorId: byDoctor, date, startTime, endTime, status })
      .expect(201)

  /** A work of `total` for the patient, with `paid` paid (a payment in the past). */
  async function workFor(patientId: string, total: number, paid = 0) {
    const res = await request(app)
      .post('/api/v1/works')
      .send({
        patientId,
        doctorId,
        items: [{ workCategoryId: categoryId, price: total, quantity: 1 }],
      })
      .expect(201)
    if (paid > 0) {
      await request(app)
        .post(`/api/v1/works/${res.body.id}/payments`)
        .send({ amount: paid, paidAt: dayKey(-1) })
        .expect(201)
    }
    return res.body.id as string
  }

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    await clearClinic()
    const prisma = getPrisma()
    doctorId = (await prisma.doctor.create({ data: { name: 'Dr. Rami' } })).id
    otherDoctorId = (await prisma.doctor.create({ data: { name: 'Dr. Lina' } })).id
    categoryId = (await prisma.workCategory.create({ data: { name: 'Filling', price: 100 } })).id
    const patient = (data: Parameters<typeof prisma.patient.create>[0]['data']) =>
      prisma.patient.create({ data }).then((p) => p.id)
    ids.ali = await patient({
      fullName: 'Ali Hassan Sweid',
      fileNumber: 'F-003',
      motherName: 'Huda',
      phone: '0991 234 567',
      dateOfBirth: dbDate('1990-05-01'),
      bloodType: 'A_POSITIVE',
    })
    ids.aliMother = await patient({
      fullName: 'Ali Sweid',
      fileNumber: 'F-001',
      motherName: 'Salma',
      phone: '0933 000 111',
      dateOfBirth: dbDate('1985-01-20'),
    })
    ids.maya = await patient({ fullName: 'Maya Nassar', fileNumber: 'F-002', motherName: 'Huda' })
    ids.omar = await patient({ fullName: 'omar khaled', fileNumber: 'F-010' })
  })

  afterAll(async () => {
    await clearClinic()
    await disconnectPrisma()
  })

  describe('finding a patient', () => {
    it('matches the full name word by word, in any order and any case', async () => {
      expect(namesOf(await list('fullName=ali sweid'))).toEqual(['Ali Hassan Sweid', 'Ali Sweid'])
      expect(namesOf(await list('fullName=SWEID hassan'))).toEqual(['Ali Hassan Sweid'])
      expect(namesOf(await list('fullName=OMAR'))).toEqual(['omar khaled'])
      expect(namesOf(await list('fullName=nobody'))).toEqual([])
    })

    it("matches the mother's name, part of the phone and the exact birth date", async () => {
      expect(namesOf(await list('motherName=huda'))).toEqual(['Ali Hassan Sweid', 'Maya Nassar'])
      expect(namesOf(await list('phone=234'))).toEqual(['Ali Hassan Sweid'])
      expect(namesOf(await list('dateOfBirth=1985-01-20'))).toEqual(['Ali Sweid'])
      expect(namesOf(await list('dateOfBirth=1985-01-21'))).toEqual([])
    })

    it('needs every filled field to match', async () => {
      expect(namesOf(await list('fullName=ali&motherName=huda'))).toEqual(['Ali Hassan Sweid'])
      expect(namesOf(await list('fullName=ali&motherName=salma&phone=0933'))).toEqual(['Ali Sweid'])
      // Right name, wrong mother: nobody.
      expect(namesOf(await list('fullName=maya&motherName=salma'))).toEqual([])
      expect((await list('fullName=ali&dateOfBirth=1990-05-01')).body.meta.total).toBe(1)
    })

    it('sorts by name or file number, and pages', async () => {
      expect(namesOf(await list())).toEqual([
        'Ali Hassan Sweid',
        'Ali Sweid',
        'Maya Nassar',
        'omar khaled',
      ])
      const byFile = await list('sort=fileNumber')
      expect(byFile.body.data.map((p: { fileNumber: string }) => p.fileNumber)).toEqual([
        'F-001',
        'F-002',
        'F-003',
        'F-010',
      ])
      const page2 = await list('limit=3&page=2')
      expect(namesOf(page2)).toEqual(['omar khaled'])
      expect(page2.body.meta).toEqual({ page: 2, limit: 3, total: 4 })
    })

    it('sorts file numbers by their value, not letter by letter', async () => {
      const files = { ali: '10', aliMother: '9', maya: '100', omar: 'B-2' }
      for (const [key, fileNumber] of Object.entries(files)) {
        await request(app)
          .patch(`/api/v1/patients/${ids[key as keyof typeof ids]}`)
          .send({ fileNumber })
          .expect(200)
      }
      const byFile = await list('sort=fileNumber&limit=2&page=2')
      expect(byFile.body.data.map((p: { fileNumber: string }) => p.fileNumber)).toEqual([
        '100',
        'B-2',
      ])
      expect(byFile.body.meta).toEqual({ page: 2, limit: 2, total: 4 })
      const first = await list('sort=fileNumber&limit=2')
      expect(first.body.data.map((p: { fileNumber: string }) => p.fileNumber)).toEqual(['9', '10'])
    })

    it('a file number is optional: blank clears it, several patients can have none, sorted last', async () => {
      for (const id of [ids.ali, ids.maya]) {
        const res = await request(app)
          .patch(`/api/v1/patients/${id}`)
          .send({ fileNumber: '  ' })
          .expect(200)
        expect(res.body.fileNumber).toBeNull()
      }
      const byFile = await list('sort=fileNumber')
      const files = byFile.body.data.map((p: { fileNumber: string | null }) => p.fileNumber)
      expect(files.slice(-2)).toEqual([null, null])
      expect(files.slice(0, -2)).not.toContain(null)
    })

    it('refuses a bad birth date or sort', async () => {
      expect((await list('dateOfBirth=1990-13-01')).status).toBe(400)
      expect((await list('sort=age')).status).toBe(400)
    })
  })

  it('a table row shows visits, the last completed visit and what is owed or refunded', async () => {
    await appointment(ids.ali, '2025-03-10', 'COMPLETED')
    await appointment(ids.ali, '2025-06-01', 'COMPLETED')
    await appointment(ids.ali, '2025-07-01', 'MISSED')
    await workFor(ids.ali, 300, 100) // 200 still to pay
    await workFor(ids.ali, 50) // 50 more
    // Maya paid 80 on a work that was then lowered to 30: 50 to give back.
    const mayaWork = await workFor(ids.maya, 80, 80)
    await request(app)
      .patch(`/api/v1/works/${mayaWork}`)
      .send({ items: [{ workCategoryId: categoryId, price: 30, quantity: 1 }] })
      .expect(200)

    const rows = (await list()).body.data as Array<Record<string, unknown>>
    const row = (id: string) => rows.find((r) => r.id === id)
    // Only visits that took place count: the missed one doesn't.
    expect(row(ids.ali)).toMatchObject({
      visitsCount: 2,
      lastVisit: '2025-06-01',
      balance: { due: 250, refund: 0 },
      bloodType: 'A_POSITIVE',
    })
    expect(row(ids.maya)).toMatchObject({
      visitsCount: 0,
      lastVisit: null,
      balance: { due: 0, refund: 50 },
    })
    expect(row(ids.omar)).toMatchObject({ balance: { due: 0, refund: 0 } })
  })

  it('the details page sums the visits and gives first, last and next visit', async () => {
    await appointment(ids.ali, '2025-03-10', 'COMPLETED')
    await appointment(ids.ali, '2025-06-01', 'COMPLETED')
    await appointment(ids.ali, '2025-07-01', 'MISSED')
    await appointment(ids.ali, '2025-08-01', 'CANCELLED')
    await appointment(ids.ali, dayKey(5), 'PENDING')
    await appointment(ids.ali, dayKey(9), 'PENDING')
    await workFor(ids.ali, 120, 20)

    const res = await request(app).get(`/api/v1/patients/${ids.ali}`)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      fullName: 'Ali Hassan Sweid',
      motherName: 'Huda',
      dateOfBirth: '1990-05-01',
      balance: { due: 100, refund: 0 },
      visits: {
        total: 6,
        byStatus: { PENDING: 2, COMPLETED: 2, MISSED: 1, CANCELLED: 1 },
        firstVisit: '2025-03-10',
        lastVisit: '2025-06-01',
        nextVisit: dayKey(5),
      },
    })

    const empty = await request(app).get(`/api/v1/patients/${ids.omar}`)
    expect(empty.body.visits).toEqual({
      total: 0,
      byStatus: { PENDING: 0, COMPLETED: 0, CANCELLED: 0, MISSED: 0 },
      firstVisit: null,
      lastVisit: null,
      nextVisit: null,
    })
    expect((await request(app).get('/api/v1/patients/nope')).status).toBe(404)
  })

  it("a patient's visits filter by status and doctor, sort by date, and page", async () => {
    await appointment(ids.ali, '2025-03-10', 'COMPLETED')
    await appointment(ids.ali, '2025-06-01', 'COMPLETED', ['10:00', '10:30'], otherDoctorId)
    await appointment(ids.ali, '2025-07-01', 'MISSED')
    // Another patient's visit is never listed.
    await appointment(ids.maya, '2025-03-10', 'COMPLETED', ['11:00', '11:30'])

    const visits = (query = '') =>
      request(app).get(`/api/v1/patients/${ids.ali}/appointments${query ? `?${query}` : ''}`)
    const datesOf = (res: request.Response) => res.body.data.map((v: { date: string }) => v.date)

    expect(datesOf(await visits())).toEqual(['2025-07-01', '2025-06-01', '2025-03-10'])
    expect(datesOf(await visits('sort=oldest'))).toEqual(['2025-03-10', '2025-06-01', '2025-07-01'])
    expect(datesOf(await visits('status=COMPLETED'))).toEqual(['2025-06-01', '2025-03-10'])
    const lina = await visits(`doctorId=${otherDoctorId}`)
    expect(lina.body.data).toMatchObject([
      { date: '2025-06-01', startTime: '10:00', doctor: { name: 'Dr. Lina' } },
    ])
    const paged = await visits('limit=2&page=2')
    expect(datesOf(paged)).toEqual(['2025-03-10'])
    expect(paged.body.meta).toEqual({ page: 2, limit: 2, total: 3 })

    expect((await visits('status=LATE')).status).toBe(400)
    expect((await request(app).get('/api/v1/patients/nope/appointments')).status).toBe(404)
  })

  it('deleting a patient deletes their works, payments, appointments and links, nobody else’s', async () => {
    const visit = (await appointment(ids.ali, '2025-03-10', 'COMPLETED')).body.id as string
    const linked = await workFor(ids.ali, 300, 100)
    await request(app)
      .post(`/api/v1/appointments/${visit}/visits`)
      .send({ workId: linked })
      .expect(201)
    await workFor(ids.ali, 50, 20)
    await appointment(ids.ali, dayKey(3), 'PENDING')
    const mayaWork = await workFor(ids.maya, 80, 80)
    await appointment(ids.maya, '2025-03-10', 'COMPLETED', ['11:00', '11:30'])

    await request(app).delete(`/api/v1/patients/${ids.ali}`).expect(204)

    const prisma = getPrisma()
    expect(await prisma.patient.findUnique({ where: { id: ids.ali } })).toBeNull()
    expect(await prisma.work.count({ where: { patientId: ids.ali } })).toBe(0)
    expect(await prisma.appointment.count({ where: { patientId: ids.ali } })).toBe(0)
    expect(await prisma.visit.count()).toBe(0)
    // Only Maya's payment is left; her work and visit are untouched.
    expect(await prisma.payment.findMany({ select: { workId: true } })).toEqual([
      { workId: mayaWork },
    ])
    expect(await prisma.appointment.count({ where: { patientId: ids.maya } })).toBe(1)
    expect(await prisma.workItem.count({ where: { work: { patientId: ids.maya } } })).toBe(1)

    expect((await request(app).delete(`/api/v1/patients/${ids.ali}`)).status).toBe(404)
  })
})
