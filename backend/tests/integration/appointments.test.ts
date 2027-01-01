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

describe.skipIf(!hasDb)('appointments API (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })
  const tomorrow = dayKey(1)
  const yesterday = dayKey(-1)
  let patientId = ''
  let doctorId = ''

  async function clearClinic() {
    const prisma = getPrisma()
    await prisma.appointment.deleteMany()
    await prisma.work.deleteMany()
    await prisma.patient.deleteMany()
    await prisma.doctor.deleteMany()
  }

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    await clearClinic()
    const prisma = getPrisma()
    patientId = (
      await prisma.patient.create({ data: { fullName: 'Maya Nassar', fileNumber: 'F-1' } })
    ).id
    doctorId = (await prisma.doctor.create({ data: { name: 'Dr. Rami' } })).id
  })

  afterAll(async () => {
    await clearClinic()
    await disconnectPrisma()
  })

  const create = (body: Record<string, unknown>) =>
    request(app)
      .post('/api/v1/appointments')
      .send({ patientId, doctorId, startTime: '09:00', endTime: '09:30', ...body })

  it('is public (no sign-in) and round-trips wall-clock date / times exactly', async () => {
    const res = await create({
      date: tomorrow,
      startTime: '23:15',
      endTime: '23:45',
      notes: 'Cleaning',
    })

    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({
      date: tomorrow,
      startTime: '23:15',
      endTime: '23:45',
      status: 'PENDING',
      notes: 'Cleaning',
      patient: { id: patientId, fullName: 'Maya Nassar', fileNumber: 'F-1' },
      doctor: { id: doctorId, name: 'Dr. Rami' },
    })

    const list = await request(app)
      .get('/api/v1/appointments')
      .query({ from: yesterday, to: dayKey(2) })
    expect(list.status).toBe(200)
    expect(list.body.data).toHaveLength(1)
    expect(list.body.data[0]).toMatchObject({
      date: tomorrow,
      startTime: '23:15',
      endTime: '23:45',
    })
  })

  it("lists only one doctor's appointments when asked", async () => {
    const otherId = (await getPrisma().doctor.create({ data: { name: 'Dr. Lina' } })).id
    const { body: mine } = await create({ date: tomorrow })
    await create({ date: tomorrow, doctorId: otherId, startTime: '10:00', endTime: '10:30' })
    const range = { from: yesterday, to: dayKey(2) }

    const all = await request(app).get('/api/v1/appointments').query(range).expect(200)
    expect(all.body.data).toHaveLength(2)
    const own = await request(app)
      .get('/api/v1/appointments')
      .query({ ...range, doctorId })
      .expect(200)
    expect(own.body.data.map((a: { id: string }) => a.id)).toEqual([mine.id])
  })

  it('applies the status rules on move', async () => {
    const { body: a } = await create({ date: tomorrow, status: 'CANCELLED' })
    const patch = (body: Record<string, unknown>) =>
      request(app).patch(`/api/v1/appointments/${a.id}`).send(body)

    expect((await patch({ date: yesterday })).body.status).toBe('CANCELLED')
    expect((await patch({ date: tomorrow })).body.status).toBe('PENDING')
    expect((await patch({ date: yesterday })).body.status).toBe('COMPLETED')
  })

  it('settles past pending appointments when listing', async () => {
    const prisma = getPrisma()
    const { body: a } = await create({ date: tomorrow })
    // Simulate time passing: push the row into the past behind the API's back.
    await prisma.appointment.update({
      where: { id: a.id },
      data: { date: new Date(`${yesterday}T00:00:00.000Z`) },
    })

    const list = await request(app)
      .get('/api/v1/appointments')
      .query({ from: yesterday, to: dayKey(2) })
    expect(list.body.data[0]).toMatchObject({ id: a.id, status: 'COMPLETED' })
  })

  it('creates a new patient first, then the appointment for them', async () => {
    const prisma = getPrisma()
    const newPatient = {
      fullName: 'Karim Fares',
      fileNumber: 'F-2',
      phone: '+961 71 000 000',
      motherName: 'Hala',
      dateOfBirth: '1990-05-17',
      bloodType: 'O_POSITIVE',
    }
    const res = await request(app)
      .post('/api/v1/appointments')
      .send({ doctorId, date: tomorrow, startTime: '09:00', endTime: '09:30', newPatient })

    expect(res.status).toBe(201)
    expect(res.body.patient).toMatchObject({ fullName: 'Karim Fares', fileNumber: 'F-2' })
    const saved = await prisma.patient.findUnique({ where: { fileNumber: 'F-2' } })
    expect(saved).toMatchObject({ motherName: 'Hala', bloodType: 'O_POSITIVE' })
    expect(saved?.dateOfBirth?.toISOString().slice(0, 10)).toBe('1990-05-17')

    // Same file number again: 409, and no second patient or appointment.
    const dup = await request(app)
      .post('/api/v1/appointments')
      .send({ doctorId, date: tomorrow, startTime: '10:00', endTime: '10:30', newPatient })
    expect(dup.status).toBe(409)
    expect(dup.body.code).toBe('PATIENT_FILE_NUMBER_TAKEN')
    expect(await prisma.patient.count()).toBe(2)
    expect(await prisma.appointment.count()).toBe(1)

    // Both an existing and a new patient: rejected.
    const both = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: tomorrow,
      startTime: '11:00',
      endTime: '11:30',
      newPatient,
    })
    expect(both.status).toBe(400)
  })

  it('validates input', async () => {
    expect((await create({ date: tomorrow, startTime: '10:00', endTime: '09:00' })).status).toBe(
      400,
    )
    expect((await create({ date: tomorrow, status: 'COMPLETED' })).status).toBe(400)
    expect((await create({ date: tomorrow, patientId: 'missing' })).status).toBe(400)
    expect((await create({ date: 'tomorrow' })).status).toBe(400)

    const tooWide = await request(app)
      .get('/api/v1/appointments')
      .query({ from: '2026-01-01', to: '2026-12-31' })
    expect(tooWide.status).toBe(400)
  })

  it('deletes, then 404s', async () => {
    const { body: a } = await create({ date: tomorrow })
    expect((await request(app).delete(`/api/v1/appointments/${a.id}`)).status).toBe(204)
    expect((await request(app).delete(`/api/v1/appointments/${a.id}`)).status).toBe(404)
    expect(
      (await request(app).patch(`/api/v1/appointments/${a.id}`).send({ notes: 'x' })).status,
    ).toBe(404)
  })

  it('serves picker lookups', async () => {
    const patients = await request(app)
      .get('/api/v1/appointments/lookups/patients')
      .query({ search: 'maya' })
    expect(patients.body.data).toEqual([
      { id: patientId, fullName: 'Maya Nassar', fileNumber: 'F-1', phone: null },
    ])
    const doctors = await request(app).get('/api/v1/appointments/lookups/doctors')
    expect(doctors.body.data).toEqual([{ id: doctorId, name: 'Dr. Rami' }])
  })

  it('refuses to double-book the patient or the doctor; cancelled ones free the slot', async () => {
    const prisma = getPrisma()
    const otherDoctor = (await prisma.doctor.create({ data: { name: 'Dr. Lina' } })).id
    const otherPatient = (
      await prisma.patient.create({ data: { fullName: 'Omar', fileNumber: 'F-9' } })
    ).id
    const first = await create({ date: tomorrow })
    expect(first.status).toBe(201)

    const patientBusy = await create({
      date: tomorrow,
      doctorId: otherDoctor,
      startTime: '09:15',
      endTime: '09:45',
    })
    expect(patientBusy.status).toBe(409)
    expect(patientBusy.body.code).toBe('APPOINTMENT_PATIENT_BUSY')
    const doctorBusy = await create({ date: tomorrow, patientId: otherPatient })
    expect(doctorBusy.status).toBe(409)
    expect(doctorBusy.body.code).toBe('APPOINTMENT_DOCTOR_BUSY')
    // Back to back, or another day: fine.
    expect((await create({ date: tomorrow, startTime: '09:30', endTime: '10:00' })).status).toBe(
      201,
    )
    expect((await create({ date: dayKey(2) })).status).toBe(201)

    // Cancelling frees the slot.
    const cancel = await request(app)
      .patch(`/api/v1/appointments/${first.body.id}`)
      .send({ status: 'CANCELLED' })
    expect(cancel.status).toBe(200)
    expect((await create({ date: tomorrow, patientId: otherPatient })).status).toBe(201)
  })

  it('two bookings of the same slot at the same moment: only one gets it', async () => {
    const prisma = getPrisma()
    const otherPatient = (
      await prisma.patient.create({ data: { fullName: 'Omar', fileNumber: 'F-9' } })
    ).id
    const results = await Promise.all([
      create({ date: tomorrow }),
      create({ date: tomorrow, patientId: otherPatient }),
      create({
        date: tomorrow,
        patientId: undefined,
        newPatient: { fullName: 'Rana', fileNumber: 'F-10' },
      }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
    expect(await prisma.appointment.count()).toBe(1)
  })

  it('file numbers are unique whatever the letter case; birth dates are not in the future', async () => {
    const newPatient = { fullName: 'Karim', fileNumber: 'f-1' }
    const dup = await request(app)
      .post('/api/v1/appointments')
      .send({ doctorId, date: tomorrow, startTime: '12:00', endTime: '12:30', newPatient })
    expect(dup.status).toBe(409)
    expect(dup.body.code).toBe('PATIENT_FILE_NUMBER_TAKEN')

    // No file number is fine, for as many new patients as needed.
    for (const [i, fullName] of ['Nour', 'Sami'].entries()) {
      const res = await request(app)
        .post('/api/v1/appointments')
        .send({
          doctorId,
          date: tomorrow,
          startTime: `1${4 + i}:00`,
          endTime: `1${4 + i}:30`,
          newPatient: { fullName, fileNumber: '' },
        })
      expect(res.status).toBe(201)
      expect(res.body.patient.fileNumber).toBeNull()
    }

    const future = await request(app)
      .post('/api/v1/appointments')
      .send({
        doctorId,
        date: tomorrow,
        startTime: '12:00',
        endTime: '12:30',
        newPatient: { fullName: 'Baby', fileNumber: 'F-77', dateOfBirth: dayKey(3) },
      })
    expect(future.status).toBe(400)
  })

  it('corrects a patient from the details page', async () => {
    const prisma = getPrisma()
    await prisma.patient.create({ data: { fullName: 'Omar', fileNumber: 'F-9' } })
    const url = `/api/v1/patients/${patientId}`

    const fixed = await request(app)
      .patch(url)
      .send({ fullName: 'Maya K. Nassar', phone: '0999', dateOfBirth: '1991-02-03' })
    expect(fixed.status).toBe(200)
    expect(fixed.body).toMatchObject({
      fullName: 'Maya K. Nassar',
      phone: '0999',
      dateOfBirth: '1991-02-03',
      fileNumber: 'F-1',
    })
    // Blank clears an optional field; null clears the birth date.
    const cleared = await request(app).patch(url).send({ phone: '', dateOfBirth: null })
    expect(cleared.body).toMatchObject({ phone: null, dateOfBirth: null })

    const taken = await request(app).patch(url).send({ fileNumber: 'f-9' })
    expect(taken.status).toBe(409)
    expect(taken.body.code).toBe('PATIENT_FILE_NUMBER_TAKEN')
    // Its own number in another case is fine.
    expect((await request(app).patch(url).send({ fileNumber: 'f-1' })).status).toBe(200)

    expect((await request(app).patch(url).send({})).status).toBe(400)
    expect(
      (
        await request(app)
          .patch(url)
          .send({ dateOfBirth: dayKey(3) })
      ).status,
    ).toBe(400)
    expect(
      (await request(app).patch('/api/v1/patients/missing').send({ fullName: 'x' })).status,
    ).toBe(404)
  })
})
