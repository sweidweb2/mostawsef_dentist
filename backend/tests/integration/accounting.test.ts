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
    await prisma.doctorSettlement.deleteMany()
    await prisma.appSetting.deleteMany({ where: { key: 'accounting' } })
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

  it('a period lists its works with only that periodâ€™s payments, and its totals', async () => {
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

  it('a period filtered by doctor has only that doctorâ€™s works and totals', async () => {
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
  describe('doctor settlements', () => {
    const settle = (body: Record<string, unknown>) =>
      request(app).post('/api/v1/accounting/settlements').send(body)

    it('settings default to 45% and can be changed (0â€“100, two decimals)', async () => {
      expect((await request(app).get('/api/v1/accounting/settings')).body).toEqual({
        doctorPercent: 45,
      })
      const saved = await request(app)
        .put('/api/v1/accounting/settings')
        .send({ doctorPercent: 40.5 })
      expect(saved.status).toBe(200)
      expect((await request(app).get('/api/v1/accounting/settings')).body).toEqual({
        doctorPercent: 40.5,
      })
      for (const doctorPercent of [-1, 100.01, 45.123, '45']) {
        const res = await request(app).put('/api/v1/accounting/settings').send({ doctorPercent })
        expect(res.status).toBe(400)
      }
    })

    it('settles a day from its payments, keeps a snapshot, and allows one active per doctor/day', async () => {
      const work = await workWith(1000, [
        { amount: 700, paidAt: '2025-04-10' },
        { amount: 100, paidAt: '2025-04-10', refund: true },
        { amount: 50, paidAt: '2025-04-11' },
      ])

      const res = await settle({ day: '2025-04-10', doctorId, lab: 100, doctorPercent: 45 })
      expect(res.status).toBe(201)
      // Net of the day (700 âˆ’ 100), lab off, 45 / 55 of the 500 left.
      expect(res.body).toMatchObject({
        day: '2025-04-10',
        doctorId,
        doctorName: 'Dr. Rami',
        total: 600,
        lab: 100,
        remaining: 500,
        doctorPercent: 45,
        centerPercent: 55,
        doctorAmount: 225,
        centerAmount: 275,
        voidedAt: null,
        isChanged: false,
      })

      const details = await request(app).get(`/api/v1/accounting/settlements/${res.body.id}`)
      expect(details.status).toBe(200)
      expect(details.body.snapshot.doctor).toEqual({ id: doctorId, name: 'Dr. Rami' })
      expect(details.body.snapshot.totals).toMatchObject({ net: 600, works: 1 })
      expect(details.body.snapshot.rows).toHaveLength(1)
      expect(details.body.snapshot.rows[0].work.id).toBe(work)
      expect(details.body.snapshot.rows[0].payments).toHaveLength(2) // not the next day's

      // The snapshot doesn't follow later edits of the data it was built from.
      await getPrisma().doctor.update({
        where: { id: doctorId },
        data: { name: 'Dr. Rami Renamed' },
      })
      const again = await request(app).get(`/api/v1/accounting/settlements/${res.body.id}`)
      expect(again.body.snapshot.doctor.name).toBe('Dr. Rami')

      const twice = await settle({ day: '2025-04-10', doctorId, lab: 0, doctorPercent: 45 })
      expect(twice.status).toBe(409)
      expect(twice.body.code).toBe('SETTLEMENT_EXISTS')
    })

    it('voids with a reason; a voided day can be settled again and stays as history', async () => {
      await workWith(400, [{ amount: 400, paidAt: '2025-04-10' }])
      const first = await settle({ day: '2025-04-10', doctorId, lab: 0, doctorPercent: 45 })

      expect(
        (
          await request(app)
            .post(`/api/v1/accounting/settlements/${first.body.id}/void`)
            .send({ reason: ' ' })
        ).status,
      ).toBe(400)
      const voided = await request(app)
        .post(`/api/v1/accounting/settlements/${first.body.id}/void`)
        .send({ reason: 'Wrong lab' })
      expect(voided.status).toBe(200)
      expect(voided.body).toMatchObject({ voidReason: 'Wrong lab', isChanged: false })
      expect(voided.body.voidedAt).toEqual(expect.any(String))
      const again = await request(app)
        .post(`/api/v1/accounting/settlements/${first.body.id}/void`)
        .send({ reason: 'Again' })
      expect(again.status).toBe(409)

      const second = await settle({ day: '2025-04-10', doctorId, lab: 40, doctorPercent: 50 })
      expect(second.status).toBe(201)
      expect(second.body).toMatchObject({ doctorAmount: 180, centerAmount: 180 })

      const month = await request(app).get('/api/v1/accounting/settlements?period=2025-04')
      expect(month.status).toBe(200)
      // Active first on the day; the totals count only active settlements.
      expect(month.body.rows.data.map((r: { id: string }) => r.id)).toEqual([
        second.body.id,
        first.body.id,
      ])
      expect(month.body.totals).toEqual({
        count: 1,
        total: 400,
        lab: 40,
        doctorAmount: 180,
        centerAmount: 180,
      })
      const otherDoctor = (await getPrisma().doctor.create({ data: { name: 'Dr. Lina' } })).id
      const filtered = await request(app).get(
        `/api/v1/accounting/settlements?period=2025-04-10&doctorId=${otherDoctor}`,
      )
      expect(filtered.body.rows.meta.total).toBe(0)
    })

    it('flags a settlement whose day changed after saving', async () => {
      const work = await workWith(500, [{ amount: 200, paidAt: '2025-04-10' }])
      const saved = await settle({ day: '2025-04-10', doctorId, lab: 0, doctorPercent: 45 })
      const list = () => request(app).get('/api/v1/accounting/settlements?period=2025-04-10')
      expect((await list()).body.rows.data[0].isChanged).toBe(false)

      await getPrisma().payment.create({
        data: { workId: work, amount: 50, paidAt: new Date('2025-04-10T00:00:00.000Z') },
      })
      expect((await list()).body.rows.data[0].isChanged).toBe(true)
      const details = await request(app).get(`/api/v1/accounting/settlements/${saved.body.id}`)
      expect(details.body.isChanged).toBe(true)
      // The saved numbers don't move.
      expect(details.body.total).toBe(200)
    })

    it('a settled day shows as changed when a work is deleted with its payments', async () => {
      const work = await workWith(500, [{ amount: 200, paidAt: '2025-04-10' }])
      const saved = await settle({ day: '2025-04-10', doctorId, lab: 0, doctorPercent: 45 })
      expect(saved.status).toBe(201)

      const deleted = await request(app)
        .delete(`/api/v1/works/${work}`)
        .query({ payments: 1, cents: 20000 })
      expect(deleted.status).toBe(204)

      // The settlement stays, as saved, and reads as changed — also with its work gone.
      const details = await request(app).get(`/api/v1/accounting/settlements/${saved.body.id}`)
      expect(details.status).toBe(200)
      expect(details.body).toMatchObject({ isChanged: true, total: 200 })
      const list = await request(app).get('/api/v1/accounting/settlements?period=2025-04-10')
      expect(list.body.rows.data[0].isChanged).toBe(true)
    })

    it('refuses a day with nothing to settle, a lab above the total, or an unknown doctor', async () => {
      // No payments.
      expect(
        (await settle({ day: '2025-04-10', doctorId, lab: 0, doctorPercent: 45 })).status,
      ).toBe(400)
      await workWith(100, [{ amount: 100, paidAt: '2025-04-01' }])

      const tooHigh = await settle({ day: '2025-04-01', doctorId, lab: 100.01, doctorPercent: 45 })
      expect(tooHigh.status).toBe(400)
      expect(
        (await settle({ day: '2025-04-01', doctorId, lab: 100, doctorPercent: 45 })).status,
      ).toBe(201)

      expect(
        (await settle({ day: '2025-04-01', doctorId: 'nope', lab: 0, doctorPercent: 45 })).status,
      ).toBe(404)
      for (const body of [
        { day: '2025-02-30', doctorId, lab: 0, doctorPercent: 45 },
        { day: '2025-04-01', doctorId, lab: -1, doctorPercent: 45 },
        { day: '2025-04-01', doctorId, lab: 0, doctorPercent: 101 },
      ]) {
        expect((await settle(body)).status).toBe(400)
      }
      expect((await request(app).get('/api/v1/accounting/settlements/nope')).status).toBe(404)
    })

    it('settles a day with more refunded than received: the doctor gives back their share', async () => {
      // 100 received and settled on the 1st; 80 of it given back on the 12th, where 60 came in.
      await workWith(100, [
        { amount: 100, paidAt: '2025-04-01' },
        { amount: 60, paidAt: '2025-04-12' },
        { amount: 80, paidAt: '2025-04-12', refund: true },
      ])
      // Such a day has no lab.
      const withLab = await settle({ day: '2025-04-12', doctorId, lab: 5, doctorPercent: 45 })
      expect(withLab.status).toBe(400)
      expect(withLab.body.details).toMatchObject({ code: 'SETTLEMENT_LAB_ON_REFUND_DAY' })

      const res = await settle({ day: '2025-04-12', doctorId, lab: 0, doctorPercent: 45 })
      expect(res.status).toBe(201)
      expect(res.body).toMatchObject({
        total: -20,
        lab: 0,
        remaining: -20,
        doctorAmount: -9,
        centerAmount: -11,
        isChanged: false,
      })
      // Over both days the doctor gets 45% of the net money (100 + 60 − 80 = 80).
      const first = await settle({ day: '2025-04-01', doctorId, lab: 0, doctorPercent: 45 })
      expect(first.body.doctorAmount + res.body.doctorAmount).toBe(36)
      const month = await request(app)
        .get('/api/v1/accounting/settlements')
        .query({ period: '2025-04', doctorId })
      expect(month.body.totals).toMatchObject({ count: 2, total: 80, doctorAmount: 36 })
    })

    it('refuses a day that has not come yet', async () => {
      const res = await settle({ day: '2099-01-01', doctorId, lab: 0, doctorPercent: 45 })
      expect(res.status).toBe(400)
      expect(res.body.details).toMatchObject({ code: 'SETTLEMENT_FUTURE_DAY' })
    })
  })
})
