import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { getPrisma } from '../../src/database/prisma.js'
import { loadTestConfig } from '../helpers/test-config.js'
import { canConnectToDatabase, disconnectPrisma, migrateTestDatabase } from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

describe.skipIf(!hasDb)('accounting API (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })
  let patientId = ''
  let doctorId = ''
  let categoryId = ''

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

  /** A work of `total`, with payments written straight to the table (dates in the past year). */
  async function workWith(
    total: number,
    payments: { amount: number; paidAt: string; refund?: boolean }[],
  ) {
    const res = await request(app)
      .post('/api/v1/works')
      .send({
        patientId,
        doctorId,
        items: [{ workCategoryId: categoryId, price: total, quantity: 1 }],
      })
    expect(res.status).toBe(201)
    const prisma = getPrisma()
    for (const p of payments) {
      await prisma.payment.create({
        data: {
          workId: res.body.id,
          type: p.refund ? 'REFUND' : 'PAYMENT',
          amount: p.amount,
          paidAt: new Date(`${p.paidAt}T00:00:00.000Z`),
        },
      })
    }
    return res.body.id as string
  }

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    await clearClinic()
    const prisma = getPrisma()
    patientId = (await prisma.patient.create({ data: { fullName: 'Maya', fileNumber: 'F-1' } })).id
    doctorId = (await prisma.doctor.create({ data: { name: 'Dr. Rami' } })).id
    categoryId = (await prisma.workCategory.create({ data: { name: 'Filling', price: 100 } })).id
  })

  afterAll(async () => {
    await clearClinic()
    await disconnectPrisma()
  })

  it('sums a year per day and per month; refunds count against the net', async () => {
    await workWith(500, [
      { amount: 100.1, paidAt: '2025-03-04' },
      { amount: 50.2, paidAt: '2025-03-04' },
      { amount: 200, paidAt: '2025-04-10' },
      { amount: 20, paidAt: '2025-04-11', refund: true },
    ])
    // Another year is left out.
    await workWith(10, [{ amount: 10, paidAt: '2024-12-31' }])

    const days = await request(app).get('/api/v1/accounting/summary?year=2025&group=day')
    expect(days.status).toBe(200)
    // Refunds lower the net but are not counted as payments.
    expect(days.body.totals).toEqual({ received: 350.3, refunded: 20, net: 330.3, count: 3 })
    expect(days.body.buckets).toEqual([
      { key: '2025-03-04', received: 150.3, refunded: 0, net: 150.3, count: 2 },
      { key: '2025-04-10', received: 200, refunded: 0, net: 200, count: 1 },
      { key: '2025-04-11', received: 0, refunded: 20, net: -20, count: 0 },
    ])

    const months = await request(app).get('/api/v1/accounting/summary?year=2025&group=month')
    expect(months.body.buckets).toEqual([
      { key: '2025-03', received: 150.3, refunded: 0, net: 150.3, count: 2 },
      { key: '2025-04', received: 200, refunded: 20, net: 180, count: 1 },
    ])
  })

  it('a period lists its works with only that period’s payments, and its totals', async () => {
    const both = await workWith(300, [
      { amount: 100, paidAt: '2025-04-10' },
      { amount: 50, paidAt: '2025-05-01' },
    ])
    const april = await workWith(80, [{ amount: 80, paidAt: '2025-04-20' }])
    await workWith(40, [{ amount: 40, paidAt: '2025-06-01' }])

    const res = await request(app).get('/api/v1/accounting/period?period=2025-04')
    expect(res.status).toBe(200)
    expect(res.body.from).toBe('2025-04-01')
    expect(res.body.to).toBe('2025-05-01')
    expect(res.body.totals).toEqual({ received: 180, refunded: 0, net: 180, count: 2, works: 2 })
    expect(res.body.rows.meta.total).toBe(2)
    const byId = Object.fromEntries(
      res.body.rows.data.map((r: { work: { id: string } }) => [r.work.id, r]),
    )
    // The May payment of the first work is not April's.
    expect(byId[both]).toMatchObject({ received: 100, net: 100, count: 1 })
    expect(byId[both].payments).toHaveLength(1)
    expect(byId[both].work.items[0]).toMatchObject({ quantity: 1, price: 300 })
    expect(byId[april]).toMatchObject({ received: 80, net: 80 })

    const day = await request(app).get('/api/v1/accounting/period?period=2025-04-10')
    expect(day.body.totals).toMatchObject({ received: 100, works: 1 })
    expect(day.body.to).toBe('2025-04-11')

    const paged = await request(app).get('/api/v1/accounting/period?period=2025-04&limit=1&page=2')
    expect(paged.body.rows.data).toHaveLength(1)
    expect(paged.body.rows.meta).toEqual({ page: 2, limit: 1, total: 2 })
  })

  it('a period filtered by doctor has only that doctor’s works and totals', async () => {
    const rami = doctorId
    const ramiWork = await workWith(100, [{ amount: 100, paidAt: '2025-04-10' }])
    doctorId = (await getPrisma().doctor.create({ data: { name: 'Dr. Lina' } })).id
    const lina = doctorId
    const linaWork = await workWith(60, [
      { amount: 60, paidAt: '2025-04-12' },
      { amount: 10, paidAt: '2025-04-13', refund: true },
    ])
    // A doctor without money in April is not a choice.
    doctorId = (await getPrisma().doctor.create({ data: { name: 'Dr. Adam' } })).id
    await workWith(30, [{ amount: 30, paidAt: '2025-05-02' }])

    const all = await request(app).get('/api/v1/accounting/period?period=2025-04')
    expect(all.body.totals).toEqual({ received: 160, refunded: 10, net: 150, count: 2, works: 2 })
    expect(all.body.doctors).toEqual([
      { id: lina, name: 'Dr. Lina' },
      { id: rami, name: 'Dr. Rami' },
    ])

    const onlyLina = await request(app).get(
      `/api/v1/accounting/period?period=2025-04&doctorId=${lina}`,
    )
    expect(onlyLina.status).toBe(200)
    expect(onlyLina.body.totals).toEqual({
      received: 60,
      refunded: 10,
      net: 50,
      count: 1,
      works: 1,
    })
    expect(onlyLina.body.rows.data.map((r: { work: { id: string } }) => r.work.id)).toEqual([
      linaWork,
    ])
    // The choices stay the same while filtering.
    expect(onlyLina.body.doctors).toHaveLength(2)

    const onlyRami = await request(app).get(
      `/api/v1/accounting/period?period=2025-04-10&doctorId=${rami}`,
    )
    expect(onlyRami.body.rows.data.map((r: { work: { id: string } }) => r.work.id)).toEqual([
      ramiWork,
    ])
  })

  it('refuses bad periods and years', async () => {
    for (const q of ['period=2025-02-30', 'period=2025-13', 'period=april', 'period=']) {
      expect((await request(app).get(`/api/v1/accounting/period?${q}`)).status).toBe(400)
    }
    expect((await request(app).get('/api/v1/accounting/summary?year=1999&group=day')).status).toBe(
      400,
    )
    expect((await request(app).get('/api/v1/accounting/summary?year=2025&group=week')).status).toBe(
      400,
    )
  })
})
