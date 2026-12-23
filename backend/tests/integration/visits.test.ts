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

describe.skipIf(!hasDb)('appointment visits API (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })
  const today = dayKey(0)
  const yesterday = dayKey(-1)
  let patientId = ''
  let otherPatientId = ''
  let doctorId = ''
  let otherDoctorId = ''
  let categoryId = ''
  let appointmentId = ''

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

  const newAppointment = async (status: 'COMPLETED' | 'CANCELLED' = 'COMPLETED') => {
    const res = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: yesterday,
      startTime: '09:00',
      endTime: '09:30',
      status,
    })
    expect(res.status).toBe(201)
    return res.body.id as string
  }

  const newWork = async (forPatient = patientId, byDoctor = doctorId) => {
    const res = await request(app)
      .post('/api/v1/works')
      .send({ patientId: forPatient, doctorId: byDoctor, items: [item(100)] })
    expect(res.status).toBe(201)
    return res.body.id as string
  }

  const item = (price: number, quantity = 1) => ({ workCategoryId: categoryId, price, quantity })

  const visits = (id = appointmentId) => `/api/v1/appointments/${id}/visits`

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    await clearClinic()
    const prisma = getPrisma()
    patientId = (await prisma.patient.create({ data: { fullName: 'Maya', fileNumber: 'F-1' } })).id
    otherPatientId = (
      await prisma.patient.create({ data: { fullName: 'Omar', fileNumber: 'F-2' } })
    ).id
    doctorId = (await prisma.doctor.create({ data: { name: 'Dr. Rami' } })).id
    otherDoctorId = (await prisma.doctor.create({ data: { name: 'Dr. Lina' } })).id
    categoryId = (await prisma.workCategory.create({ data: { name: 'Filling', price: 100 } })).id
    appointmentId = await newAppointment()
  })

  afterAll(async () => {
    await clearClinic()
    await disconnectPrisma()
  })

  it('links an existing work with a payment and lists it', async () => {
    const workId = await newWork()
    const res = await request(app)
      .post(visits())
      .send({ workId, payment: { amount: 40, paidAt: today } })
    expect(res.status).toBe(201)
    expect(res.body.work).toMatchObject({ id: workId, paid: 40, remaining: 60 })

    const list = await request(app).get(visits())
    expect(list.status).toBe(200)
    expect(list.body.works.map((w: { id: string }) => w.id)).toEqual([workId])
  })

  it('creates a new work for the appointment patient and doctor, with its first payment', async () => {
    const res = await request(app)
      .post(visits())
      .send({
        newWork: { items: [item(125, 2)] },
        payment: { amount: 50, paidAt: today, notes: 'cash' },
      })
    expect(res.status).toBe(201)
    expect(res.body.work).toMatchObject({
      patientId,
      doctorId,
      total: 250,
      paid: 50,
      remaining: 200,
    })
    expect(await getPrisma().payment.count({ where: { workId: res.body.work.id } })).toBe(1)
  })

  it('rolls everything back when the payment is refused', async () => {
    const res = await request(app)
      .post(visits())
      .send({
        newWork: { items: [item(100)] },
        payment: { amount: 150, paidAt: today },
      })
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('PAYMENT_EXCEEDS_REMAINING')
    const prisma = getPrisma()
    expect(await prisma.work.count()).toBe(0)
    expect(await prisma.visit.count()).toBe(0)
  })

  it('refuses duplicates, other patients or doctors, closed appointments and bad bodies', async () => {
    const workId = await newWork()
    expect((await request(app).post(visits()).send({ workId })).status).toBe(201)

    const dup = await request(app).post(visits()).send({ workId })
    expect(dup.status).toBe(409)
    expect(dup.body.code).toBe('VISIT_EXISTS')

    const foreign = await request(app)
      .post(visits())
      .send({ workId: await newWork(otherPatientId) })
    expect(foreign.status).toBe(400)

    const otherDoctor = await request(app)
      .post(visits())
      .send({ workId: await newWork(patientId, otherDoctorId) })
    expect(otherDoctor.status).toBe(400)

    const cancelled = await newAppointment('CANCELLED')
    const closed = await request(app).post(visits(cancelled)).send({ workId })
    expect(closed.status).toBe(409)
    expect(closed.body.code).toBe('APPOINTMENT_CLOSED')

    const both = await request(app)
      .post(visits())
      .send({ workId, newWork: { items: [item(1)] } })
    expect(both.status).toBe(400)

    const future = await request(app)
      .post(visits())
      .send({ workId: await newWork(), payment: { amount: 1, paidAt: dayKey(2) } })
    expect(future.status).toBe(400)

    expect((await request(app).get(visits('missing'))).status).toBe(404)
  })

  it('a linked work cannot be deleted until it is unlinked', async () => {
    const workId = await newWork()
    await request(app).post(visits()).send({ workId })

    const blocked = await request(app).delete(`/api/v1/works/${workId}`)
    expect(blocked.status).toBe(409)
    expect(blocked.body.code).toBe('WORK_HAS_VISITS')

    expect((await request(app).delete(`${visits()}/${workId}`)).status).toBe(204)
    expect((await request(app).delete(`${visits()}/${workId}`)).status).toBe(404)
    expect((await request(app).delete(`/api/v1/works/${workId}`)).status).toBe(204)
  })

  it('keeps the patient, doctor and a visit status while works are linked; no delete until unlinked', async () => {
    const workId = await newWork()
    await request(app).post(visits()).send({ workId })

    const moved = await request(app)
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ patientId: otherPatientId })
    expect(moved.status).toBe(409)
    expect(moved.body.code).toBe('APPOINTMENT_HAS_VISITS')
    const redoctored = await request(app)
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ doctorId: otherDoctorId })
    expect(redoctored.status).toBe(409)
    for (const status of ['MISSED', 'CANCELLED']) {
      const closed = await request(app)
        .patch(`/api/v1/appointments/${appointmentId}`)
        .send({ status })
      expect(closed.status).toBe(409)
      expect(closed.body.code).toBe('APPOINTMENT_HAS_VISITS')
    }

    const blocked = await request(app).delete(`/api/v1/appointments/${appointmentId}`)
    expect(blocked.status).toBe(409)
    expect(blocked.body.code).toBe('APPOINTMENT_HAS_VISITS')

    expect((await request(app).delete(`${visits()}/${workId}`)).status).toBe(204)
    expect((await request(app).delete(`/api/v1/appointments/${appointmentId}`)).status).toBe(204)
    expect(await getPrisma().work.count({ where: { id: workId } })).toBe(1)
  })

  it('a work with payments stays with its patient and doctor', async () => {
    const workId = await newWork()
    const paid = await request(app)
      .post(`/api/v1/works/${workId}/payments`)
      .send({ amount: 40, paidAt: yesterday })
    expect(paid.status).toBe(201)

    const moved = await request(app)
      .patch(`/api/v1/works/${workId}`)
      .send({ patientId: otherPatientId })
    expect(moved.status).toBe(409)
    expect(moved.body.code).toBe('WORK_HAS_PAYMENTS')
    // Accounting counts the money per doctor: it can't move to another one either.
    const redoctored = await request(app)
      .patch(`/api/v1/works/${workId}`)
      .send({ doctorId: otherDoctorId })
    expect(redoctored.status).toBe(409)
    expect(redoctored.body.code).toBe('WORK_HAS_PAYMENTS')
    // Unpaid works still move freely.
    const unpaid = await newWork()
    const free = await request(app)
      .patch(`/api/v1/works/${unpaid}`)
      .send({ doctorId: otherDoctorId })
    expect(free.status).toBe(200)
  })
})
