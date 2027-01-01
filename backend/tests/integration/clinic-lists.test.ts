import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { getPrisma } from '../../src/database/prisma.js'
import { loadTestConfig } from '../helpers/test-config.js'
import { canConnectToDatabase, disconnectPrisma, migrateTestDatabase } from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

/**
 * The clinic's reference lists against the real database — doctors and the price list (work
 * categories) — and the doctors' monthly appointment stats.
 */
describe.skipIf(!hasDb)('doctors and price list API (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })
  let patientId = ''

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

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    await clearClinic()
    patientId = (
      await getPrisma().patient.create({ data: { fullName: 'Maya', fileNumber: 'F-1' } })
    ).id
  })

  afterAll(async () => {
    await clearClinic()
    await disconnectPrisma()
  })

  const newDoctor = async (name: string, phone?: string) =>
    (await request(app).post('/api/v1/doctors').send({ name, phone }).expect(201)).body as {
      id: string
    }
  const newCategory = async (name: string, price: number) =>
    (await request(app).post('/api/v1/work-categories').send({ name, price }).expect(201)).body as {
      id: string
    }

  describe('doctors', () => {
    it('creates active, lists by name, edits, and validates', async () => {
      const rami = await newDoctor('Dr. Rami', ' 0599 111 ')
      await newDoctor('Dr. Adam')
      expect(rami).toMatchObject({ name: 'Dr. Rami', phone: '0599 111', isActive: true })

      const list = await request(app).get('/api/v1/doctors')
      expect(list.body.data.map((d: { name: string }) => d.name)).toEqual(['Dr. Adam', 'Dr. Rami'])
      expect(list.body.meta.total).toBe(2)

      const edited = await request(app)
        .patch(`/api/v1/doctors/${rami.id}`)
        .send({ name: 'Dr. Rami Khoury', phone: '' })
      expect(edited.body).toMatchObject({ name: 'Dr. Rami Khoury', phone: null, isActive: true })

      expect((await request(app).post('/api/v1/doctors').send({ name: '  ' })).status).toBe(400)
      expect((await request(app).patch(`/api/v1/doctors/${rami.id}`).send({})).status).toBe(400)
      expect((await request(app).patch('/api/v1/doctors/nope').send({ name: 'x' })).status).toBe(
        404,
      )
      expect((await request(app).delete('/api/v1/doctors/nope')).status).toBe(404)
    })

    it('deletes a doctor without history; one with an appointment or a work stays', async () => {
      const free = await newDoctor('Dr. Free')
      const booked = await newDoctor('Dr. Booked')
      const working = await newDoctor('Dr. Working')
      const category = await newCategory('Filling', 100)
      await request(app)
        .post('/api/v1/appointments')
        .send({
          patientId,
          doctorId: booked.id,
          date: '2025-03-10',
          startTime: '09:00',
          endTime: '09:30',
        })
        .expect(201)
      await request(app)
        .post('/api/v1/works')
        .send({
          patientId,
          doctorId: working.id,
          items: [{ workCategoryId: category.id, price: 100, quantity: 1 }],
        })
        .expect(201)

      expect((await request(app).delete(`/api/v1/doctors/${free.id}`)).status).toBe(204)
      for (const doctor of [booked, working]) {
        const res = await request(app).delete(`/api/v1/doctors/${doctor.id}`)
        expect(res.status).toBe(409)
        expect(res.body.code).toBe('DOCTOR_IN_USE')
      }
      expect((await request(app).get('/api/v1/doctors')).body.meta.total).toBe(2)
    })

    it('counts each doctor’s appointments per day and status for a month', async () => {
      const rami = await newDoctor('Dr. Rami')
      const lina = await newDoctor('Dr. Lina')
      const book = (doctorId: string, date: string, startTime: string, status: string) =>
        request(app)
          .post('/api/v1/appointments')
          .send({
            patientId,
            doctorId,
            date,
            startTime,
            endTime: startTime.replace(':00', ':30'),
            status,
          })
          .expect(201)
      await book(rami.id, '2025-03-01', '09:00', 'COMPLETED')
      await book(rami.id, '2025-03-01', '10:00', 'MISSED')
      await book(rami.id, '2025-03-31', '09:00', 'COMPLETED')
      await book(lina.id, '2025-03-15', '11:00', 'CANCELLED')
      // Another month is left out.
      await book(rami.id, '2025-04-01', '09:00', 'COMPLETED')

      const res = await request(app).get('/api/v1/doctors/stats?month=2025-03')
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({ month: '2025-03', daysInMonth: 31 })
      const of = (id: string) =>
        res.body.data.find((d: { doctorId: string }) => d.doctorId === id).counts
      const ramiCounts = of(rami.id)
      expect(ramiCounts.COMPLETED).toHaveLength(31)
      expect(ramiCounts.COMPLETED[0]).toBe(1)
      expect(ramiCounts.MISSED[0]).toBe(1)
      expect(ramiCounts.COMPLETED[30]).toBe(1)
      expect(ramiCounts.COMPLETED.reduce((a: number, b: number) => a + b, 0)).toBe(2)
      expect(of(lina.id).CANCELLED[14]).toBe(1)

      const feb = await request(app).get('/api/v1/doctors/stats?month=2025-02')
      expect(feb.body).toMatchObject({ daysInMonth: 28, data: [] })
      expect((await request(app).get('/api/v1/doctors/stats?month=2025-13')).status).toBe(400)
    })

    it("counts a doctor's work categories of one month", async () => {
      const rami = await newDoctor('Dr. Rami')
      const lina = await newDoctor('Dr. Lina')
      const filling = await newCategory('Filling', 50)
      const cleaning = await newCategory('Cleaning', 30)
      // Items count in the month they were done (`addedOn`, the clinic's day), whenever the work
      // was recorded.
      const addWork = (
        doctorId: string,
        addedOn: string,
        items: { workCategoryId: string; quantity: number }[],
        createdAt = new Date(`${addedOn}T12:00:00`),
      ) =>
        getPrisma().work.create({
          data: {
            patientId,
            doctorId,
            total: 0,
            remaining: 0,
            createdAt,
            items: {
              create: items.map((i) => ({
                ...i,
                price: 0,
                addedOn: new Date(`${addedOn}T00:00:00.000Z`),
              })),
            },
          },
        })
      await addWork(rami.id, '2025-03-01', [
        { workCategoryId: filling.id, quantity: 3 },
        { workCategoryId: cleaning.id, quantity: 1 },
      ])
      // Recorded in April for a March appointment: counts in March.
      await addWork(
        rami.id,
        '2025-03-31',
        [{ workCategoryId: filling.id, quantity: 2 }],
        new Date(2025, 3, 2, 9),
      )
      // Another month and another doctor are left out.
      await addWork(rami.id, '2025-04-01', [{ workCategoryId: cleaning.id, quantity: 9 }])
      await addWork(lina.id, '2025-03-10', [{ workCategoryId: cleaning.id, quantity: 9 }])

      const res = await request(app).get(`/api/v1/doctors/${rami.id}/work-stats?month=2025-03`)
      expect(res.status).toBe(200)
      expect(res.body).toEqual({
        doctorId: rami.id,
        month: '2025-03',
        data: [
          { workCategoryId: filling.id, name: 'Filling', quantity: 5, works: 2 },
          { workCategoryId: cleaning.id, name: 'Cleaning', quantity: 1, works: 1 },
        ],
      })

      const feb = await request(app).get(`/api/v1/doctors/${rami.id}/work-stats?month=2025-02`)
      expect(feb.body.data).toEqual([])
      const unknown = await request(app).get('/api/v1/doctors/nope/work-stats?month=2025-03')
      expect(unknown.status).toBe(404)
      const bad = await request(app).get(`/api/v1/doctors/${rami.id}/work-stats?month=2025-3`)
      expect(bad.status).toBe(400)
    })
  })

  describe('price list (work categories)', () => {
    it('creates, lists by name and refuses a duplicate name', async () => {
      await newCategory('Whitening', 150)
      const filling = await newCategory('Filling', 99.5)
      expect(filling).toMatchObject({ name: 'Filling', price: 99.5, isActive: true })

      const list = await request(app).get('/api/v1/work-categories')
      expect(list.body.data.map((c: { name: string }) => c.name)).toEqual(['Filling', 'Whitening'])

      const duplicate = await request(app)
        .post('/api/v1/work-categories')
        .send({ name: 'Filling', price: 10 })
      expect(duplicate.status).toBe(409)
      expect(duplicate.body.code).toBe('WORK_CATEGORY_NAME_TAKEN')
      const rename = await request(app)
        .patch(`/api/v1/work-categories/${filling.id}`)
        .send({ name: 'Whitening' })
      expect(rename.status).toBe(409)

      for (const body of [{ name: 'X', price: -1 }, { name: 'X', price: 1.234 }, { price: 5 }]) {
        expect((await request(app).post('/api/v1/work-categories').send(body)).status).toBe(400)
      }
    })

    it('a new price is for new works only; a new name shows on old works too', async () => {
      const filling = await newCategory('Filling', 100)
      const work = await request(app)
        .post('/api/v1/works')
        .send({
          patientId,
          doctorId: (await newDoctor('Dr. Rami')).id,
          items: [{ workCategoryId: filling.id, price: 100, quantity: 2 }],
        })
        .expect(201)

      await request(app)
        .patch(`/api/v1/work-categories/${filling.id}`)
        .send({ name: 'Composite filling', price: 140 })
        .expect(200)

      const after = await request(app).get(`/api/v1/works/${work.body.id}`)
      expect(after.body.total).toBe(200)
      expect(after.body.items[0]).toMatchObject({
        price: 100,
        quantity: 2,
        workCategory: { name: 'Composite filling' },
      })
    })

    it('deletes an unused category; one used by a work stays', async () => {
      const unused = await newCategory('Unused', 10)
      const used = await newCategory('Used', 20)
      await request(app)
        .post('/api/v1/works')
        .send({
          patientId,
          doctorId: (await newDoctor('Dr. Rami')).id,
          items: [{ workCategoryId: used.id, price: 20, quantity: 1 }],
        })
        .expect(201)

      expect((await request(app).delete(`/api/v1/work-categories/${unused.id}`)).status).toBe(204)
      const blocked = await request(app).delete(`/api/v1/work-categories/${used.id}`)
      expect(blocked.status).toBe(409)
      expect(blocked.body.code).toBe('WORK_CATEGORY_IN_USE')
      expect((await request(app).delete('/api/v1/work-categories/nope')).status).toBe(404)
    })
  })
})
