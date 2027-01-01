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

describe.skipIf(!hasDb)('works with items (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })
  let patientId = ''
  let doctorId = ''
  let otherDoctorId = ''
  let filling = ''
  let cleaning = ''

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

  const item = (workCategoryId: string, price: number, quantity = 1) => ({
    workCategoryId,
    price,
    quantity,
  })

  const createWork = (
    items: (ReturnType<typeof item> & { chartType?: string; teeth?: string[] })[],
  ) => request(app).post('/api/v1/works').send({ patientId, doctorId, items })

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    await clearClinic()
    const prisma = getPrisma()
    patientId = (await prisma.patient.create({ data: { fullName: 'Maya', fileNumber: 'F-1' } })).id
    doctorId = (await prisma.doctor.create({ data: { name: 'Dr. Rami' } })).id
    otherDoctorId = (await prisma.doctor.create({ data: { name: 'Dr. Lina' } })).id
    filling = (await prisma.workCategory.create({ data: { name: 'Filling', price: 100 } })).id
    cleaning = (await prisma.workCategory.create({ data: { name: 'Cleaning', price: 30.5 } })).id
  })

  afterAll(async () => {
    await clearClinic()
    await disconnectPrisma()
  })

  it('totals price × quantity of every item, in the order they were added', async () => {
    const res = await createWork([item(filling, 100, 2), item(cleaning, 30.5)])
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ total: 230.5, paid: 0, remaining: 230.5, balance: 'due' })
    expect(
      res.body.items.map((i: { workCategory: { name: string }; amount: number }) => [
        i.workCategory.name,
        i.amount,
      ]),
    ).toEqual([
      ['Filling', 200],
      ['Cleaning', 30.5],
    ])
  })

  it('replacing the items recomputes the total and keeps what was paid', async () => {
    const { body: work } = await createWork([item(filling, 100, 2)])
    await request(app)
      .post(`/api/v1/works/${work.id}/payments`)
      .send({ amount: 150, paidAt: dayKey(0) })

    // Lowered below what was paid: the difference becomes a refund due.
    const lowered = await request(app)
      .patch(`/api/v1/works/${work.id}`)
      .send({ items: [item(filling, 100), item(cleaning, 20)] })
    expect(lowered.status).toBe(200)
    expect(lowered.body).toMatchObject({ total: 120, paid: 150, remaining: -30, balance: 'refund' })
    expect(lowered.body.items).toHaveLength(2)
    expect(await getPrisma().workItem.count({ where: { workId: work.id } })).toBe(2)
  })

  it('edits items in place: kept items and teeth keep their day, new ones are done today', async () => {
    const { body: work } = await createWork([
      { ...item(filling, 100), chartType: 'ADULT', teeth: ['16'] },
    ])
    const prisma = getPrisma()
    // Done five days ago.
    const earlier = new Date(`${dayKey(-5)}T00:00:00.000Z`)
    await prisma.workItem.updateMany({ where: { workId: work.id }, data: { addedOn: earlier } })
    await prisma.workItemTooth.updateMany({
      where: { workItem: { workId: work.id } },
      data: { addedOn: earlier },
    })

    const res = await request(app)
      .patch(`/api/v1/works/${work.id}`)
      .send({
        items: [
          { ...item(filling, 90, 2), chartType: 'ADULT', teeth: ['16', '17'] },
          item(cleaning, 30.5),
        ],
      })
    expect(res.status).toBe(200)
    expect(res.body.total).toBe(210.5)
    const [kept, added] = res.body.items
    // The same row, updated in place: its day stays.
    expect(kept).toMatchObject({
      id: work.items[0].id,
      price: 90,
      quantity: 2,
      addedOn: dayKey(-5),
    })
    expect(added).toMatchObject({ workCategoryId: cleaning, addedOn: dayKey(0) })
    const teeth = await prisma.workItemTooth.findMany({
      where: { workItemId: kept.id },
      orderBy: { toothCode: 'asc' },
    })
    expect(teeth.map((t) => [t.toothCode, t.addedOn.toISOString().slice(0, 10)])).toEqual([
      ['16', dayKey(-5)],
      ['17', dayKey(0)],
    ])

    // Removing a tooth and an item deletes just those rows.
    const trimmed = await request(app)
      .patch(`/api/v1/works/${work.id}`)
      .send({ items: [{ ...item(filling, 90), chartType: 'ADULT', teeth: ['17'] }] })
    expect(trimmed.status).toBe(200)
    expect(trimmed.body.items).toMatchObject([{ id: kept.id, teeth: ['17'], addedOn: dayKey(-5) }])
    expect(await prisma.workItem.count({ where: { workId: work.id } })).toBe(1)
  })

  it('the timeline groups the work by day: appointments, opening, payments, money so far', async () => {
    const { body: work } = await createWork([item(filling, 100)])
    const prisma = getPrisma()
    const at = (time: string) => new Date(`1970-01-01T${time}:00.000Z`)
    // Done in an appointment before it was recorded, and one more still to come.
    for (const [offset, status, start] of [
      [2, 'PENDING', '11:00'],
      [-3, 'COMPLETED', '09:00'],
    ] as const) {
      const appointment = await prisma.appointment.create({
        data: {
          date: new Date(`${dayKey(offset)}T00:00:00.000Z`),
          startTime: at(start),
          endTime: at('11:30'),
          status,
          patientId,
          doctorId,
        },
      })
      await prisma.visit.create({ data: { appointmentId: appointment.id, workId: work.id } })
    }
    for (const amount of [30, 20]) {
      const paid = await request(app)
        .post(`/api/v1/works/${work.id}/payments`)
        .send({ amount, paidAt: dayKey(0) })
      expect(paid.status).toBe(201)
    }

    const res = await request(app).get(`/api/v1/works/${work.id}/timeline`)
    expect(res.status).toBe(200)
    expect(res.body.workId).toBe(work.id)
    type Day = { date: string; paidToDate: number; events: { kind: string }[] }
    expect(
      (res.body.days as Day[]).map((d) => [d.date, d.events.map((e) => e.kind), d.paidToDate]),
    ).toEqual([
      [dayKey(-3), ['visit'], 0],
      [dayKey(0), ['opened', 'payment', 'payment'], 50],
      [dayKey(2), ['visit'], 50],
    ])
    expect(res.body.days[0].events[0].appointment).toMatchObject({
      date: dayKey(-3),
      startTime: '09:00',
      endTime: '11:30',
      status: 'COMPLETED',
      doctor: { id: doctorId, name: 'Dr. Rami' },
    })
    expect(res.body.days[1].events[1].payment).toMatchObject({ amount: 30, type: 'PAYMENT' })

    const missing = await request(app).get('/api/v1/works/cmissing0000000000000000/timeline')
    expect(missing.status).toBe(404)
    expect(missing.body.code).toBe('WORK_NOT_FOUND')
  })

  it('refuses unknown categories, no items and repeated categories', async () => {
    expect((await createWork([item('missing', 1)])).status).toBe(400)
    expect((await createWork([])).status).toBe(400)
    expect((await createWork([item(filling, 1), item(filling, 2)])).status).toBe(400)
    expect(await getPrisma().work.count()).toBe(0)
  })

  it('filters by a category the work includes; a used category cannot be deleted', async () => {
    await createWork([item(filling, 100), item(cleaning, 30)])
    await createWork([item(filling, 100)])

    const withCleaning = await request(app).get(`/api/v1/works?workCategoryId=${cleaning}`)
    expect(withCleaning.body.meta.total).toBe(1)

    const blocked = await request(app).delete(`/api/v1/work-categories/${cleaning}`)
    expect(blocked.status).toBe(409)
  })

  it('a work in an appointment keeps its doctor; its items can still change', async () => {
    const { body: work } = await createWork([item(filling, 100)])
    const appointment = await request(app)
      .post('/api/v1/appointments')
      .send({
        patientId,
        doctorId,
        date: dayKey(-1),
        startTime: '09:00',
        endTime: '09:30',
        status: 'COMPLETED',
      })
    const linked = await request(app)
      .post(`/api/v1/appointments/${appointment.body.id}/visits`)
      .send({ workId: work.id })
    expect(linked.status).toBe(201)

    const moved = await request(app)
      .patch(`/api/v1/works/${work.id}`)
      .send({ doctorId: otherDoctorId })
    expect(moved.status).toBe(409)
    expect(moved.body.code).toBe('WORK_HAS_VISITS')

    const repriced = await request(app)
      .patch(`/api/v1/works/${work.id}`)
      .send({ doctorId, items: [item(filling, 80, 2)] })
    expect(repriced.status).toBe(200)
    expect(repriced.body.total).toBe(160)
  })
  it("a refund can't be dated before the work's first payment, nor that payment moved after it", async () => {
    const { body: work } = await createWork([item(filling, 100)])
    const payments = `/api/v1/works/${work.id}/payments`
    const { body: paid } = await request(app)
      .post(payments)
      .send({ amount: 100, paidAt: dayKey(-5) })
      .expect(201)
    // Lowered to 50 after it was paid: 50 to give back.
    await request(app)
      .patch(`/api/v1/works/${work.id}`)
      .send({ items: [item(filling, 50)] })
      .expect(200)

    const early = await request(app)
      .post(payments)
      .send({ type: 'REFUND', amount: 50, paidAt: dayKey(-6) })
    expect(early.status).toBe(409)
    expect(early.body.code).toBe('REFUND_BEFORE_PAYMENT')

    const { body: refund } = await request(app)
      .post(payments)
      .send({ type: 'REFUND', amount: 50, paidAt: dayKey(-5) }) // same day: fine
      .expect(201)
    // Moving the refund earlier, or the payment after it, is refused; other edits are fine.
    const refundEarlier = await request(app)
      .patch(`${payments}/${refund.payment.id}`)
      .send({ paidAt: dayKey(-7) })
    expect(refundEarlier.body.code).toBe('REFUND_BEFORE_PAYMENT')
    const paymentLater = await request(app)
      .patch(`${payments}/${paid.payment.id}`)
      .send({ paidAt: dayKey(-1) })
    expect(paymentLater.body.code).toBe('REFUND_BEFORE_PAYMENT')
    await request(app).patch(`${payments}/${paid.payment.id}`).send({ notes: 'cash' }).expect(200)
    // The 50 given back needs the 100 paid: lowering it would leave money owed after a refund.
    const lowered = await request(app).patch(`${payments}/${paid.payment.id}`).send({ amount: 60 })
    expect(lowered.body.code).toBe('PAYMENT_BELOW_REFUNDED')
    // Both rows count (they keep the work with its people and stop its deletion).
    const { body: current } = await request(app).get(`/api/v1/works/${work.id}`).expect(200)
    expect(current).toMatchObject({ paid: 50, paymentCount: 2 })
    await request(app)
      .patch(`${payments}/${refund.payment.id}`)
      .send({ paidAt: dayKey(-2) })
      .expect(200)
  })
})
