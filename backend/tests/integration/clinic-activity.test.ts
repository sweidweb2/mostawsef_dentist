import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { getPrisma } from '../../src/database/prisma.js'
import { loadTestConfig } from '../helpers/test-config.js'
import { canConnectToDatabase, disconnectPrisma, migrateTestDatabase } from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

const pad = (n: number) => String(n).padStart(2, '0')
const tomorrow = (() => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
})()

/**
 * Every create / update / delete of the clinic area reaches the activity engine (the SUPER
 * portal's "Activity logs"): through the real routes, services and database.
 */
describe.skipIf(!hasDb)('clinic CRUD → activity log (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })

  async function clearClinic() {
    const prisma = getPrisma()
    await prisma.appointment.deleteMany()
    await prisma.work.deleteMany()
    await prisma.patient.deleteMany()
    await prisma.doctor.deleteMany()
    await prisma.workCategory.deleteMany()
  }

  /** Actions logged for one entity, oldest first. */
  async function actionsFor(entityId: string) {
    const rows = await getPrisma().activityLog.findMany({
      where: { entityId },
      orderBy: { createdAt: 'asc' },
    })
    return rows.map((row) => ({ action: row.action, outcome: row.outcome, userId: row.userId }))
  }

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(clearClinic)

  afterAll(async () => {
    await clearClinic()
    await disconnectPrisma()
  })

  it('logs doctor create, update and delete', async () => {
    const created = await request(app).post('/api/v1/doctors').send({ name: 'Dr. Rami' })
    expect(created.status).toBe(201)
    const id = created.body.id as string

    expect((await request(app).patch(`/api/v1/doctors/${id}`).send({ phone: '0599' })).status).toBe(
      200,
    )
    expect((await request(app).delete(`/api/v1/doctors/${id}`)).status).toBe(204)

    expect(await actionsFor(id)).toEqual([
      // The clinic works without signing in: no user, still a successful clinic action.
      { action: 'doctor.create', outcome: 'SUCCESS', userId: null },
      { action: 'doctor.update', outcome: 'SUCCESS', userId: null },
      { action: 'doctor.delete', outcome: 'SUCCESS', userId: null },
    ])
  })

  it('logs work category create, update and delete', async () => {
    const created = await request(app)
      .post('/api/v1/work-categories')
      .send({ name: 'Filling', price: 25 })
    expect(created.status).toBe(201)
    const id = created.body.id as string

    expect(
      (await request(app).patch(`/api/v1/work-categories/${id}`).send({ price: 30 })).status,
    ).toBe(200)
    expect((await request(app).delete(`/api/v1/work-categories/${id}`)).status).toBe(204)

    expect((await actionsFor(id)).map((row) => row.action)).toEqual([
      'work-category.create',
      'work-category.update',
      'work-category.delete',
    ])
  })

  it('logs appointment create, update and delete, and the patient created with it', async () => {
    const doctor = await getPrisma().doctor.create({ data: { name: 'Dr. Lina' } })

    const created = await request(app)
      .post('/api/v1/appointments')
      .send({
        doctorId: doctor.id,
        date: tomorrow,
        startTime: '09:00',
        endTime: '09:30',
        newPatient: { fullName: 'Maya Nassar', fileNumber: 'F-77' },
      })
    expect(created.status).toBe(201)
    const id = created.body.id as string
    const patientId = created.body.patientId as string

    expect(
      (await request(app).patch(`/api/v1/appointments/${id}`).send({ notes: 'Bring X-ray' }))
        .status,
    ).toBe(200)
    expect((await request(app).delete(`/api/v1/appointments/${id}`)).status).toBe(204)

    expect((await actionsFor(id)).map((row) => row.action)).toEqual([
      'appointment.create',
      'appointment.update',
      'appointment.delete',
    ])
    expect((await actionsFor(patientId)).map((row) => row.action)).toEqual(['patient.create'])

    // Ids only in the details — never the patient's name.
    const patientLog = await getPrisma().activityLog.findFirstOrThrow({
      where: { entityId: patientId },
    })
    expect(patientLog.meta).toEqual({ appointmentId: id })
    expect(JSON.stringify(patientLog)).not.toContain('Maya')
  })
})
