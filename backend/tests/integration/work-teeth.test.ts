import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { getPrisma } from '../../src/database/prisma.js'
import { loadTestConfig } from '../helpers/test-config.js'
import { canConnectToDatabase, disconnectPrisma, migrateTestDatabase } from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

const pad = (n: number) => String(n).padStart(2, '0')
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

type Item = {
  workCategoryId: string
  price: number
  quantity: number
  chartType?: 'ADULT' | 'CHILD' | 'MIXED' | null
  teeth?: string[]
}

describe.skipIf(!hasDb)('work item teeth (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })
  let patientId = ''
  let doctorId = ''
  /** REQUIRED + PER_TOOTH */
  let filling = ''
  /** OPTIONAL + MANUAL */
  let canal = ''
  /** NONE */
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

  const createWork = (items: Item[]) =>
    request(app).post('/api/v1/works').send({ patientId, doctorId, items })
  const patchItems = (id: string, items: Item[]) =>
    request(app).patch(`/api/v1/works/${id}`).send({ items })
  const teethOf = (body: { items: { teeth: string[] }[] }) => body.items.map((i) => i.teeth)

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    await clearClinic()
    const prisma = getPrisma()
    patientId = (await prisma.patient.create({ data: { fullName: 'Maya' } })).id
    doctorId = (await prisma.doctor.create({ data: { name: 'Dr. Rami' } })).id
    const category = (name: string, price: number, extra: object) =>
      request(app)
        .post('/api/v1/work-categories')
        .send({ name, price, ...extra })
        .then((res) => {
          expect(res.status).toBe(201)
          return res.body.id as string
        })
    filling = await category('Filling', 50, {
      toothSelection: 'REQUIRED',
      quantityMode: 'PER_TOOTH',
      chartColor: '#3b82f6',
    })
    canal = await category('Root canal', 200, { toothSelection: 'OPTIONAL' })
    cleaning = await category('Cleaning', 30, {})
  })

  afterAll(async () => {
    await clearClinic()
    await disconnectPrisma()
  })

  it('saves teeth and chart; PER_TOOTH quantity is the number of teeth', async () => {
    const res = await createWork([
      { workCategoryId: filling, price: 50, quantity: 9, chartType: 'ADULT', teeth: ['26', '16'] },
      { workCategoryId: cleaning, price: 30, quantity: 1 },
    ])
    expect(res.status).toBe(201)
    expect(res.body.items[0]).toMatchObject({
      chartType: 'ADULT',
      teeth: ['16', '26'],
      quantity: 2,
    })
    expect(res.body.items[1]).toMatchObject({ chartType: null, teeth: [] })
    expect(res.body.total).toBe(130)

    // Reopening shows the same teeth and chart.
    const again = await request(app).get(`/api/v1/works/${res.body.id}`)
    expect(again.body.items[0]).toMatchObject({ chartType: 'ADULT', teeth: ['16', '26'] })
  })

  it('refuses bad teeth with 400 and writes nothing', async () => {
    const bad: Item[][] = [
      [{ workCategoryId: filling, price: 50, quantity: 1, chartType: 'ADULT', teeth: ['19'] }],
      [
        {
          workCategoryId: filling,
          price: 50,
          quantity: 1,
          chartType: 'ADULT',
          teeth: ['16', '16'],
        },
      ],
      [{ workCategoryId: filling, price: 50, quantity: 1, chartType: 'ADULT', teeth: ['55'] }],
      [{ workCategoryId: filling, price: 50, quantity: 1, teeth: ['16'] }],
      [{ workCategoryId: filling, price: 50, quantity: 1, chartType: 'ADULT', teeth: [] }],
      [{ workCategoryId: cleaning, price: 30, quantity: 1, chartType: 'ADULT', teeth: ['16'] }],
    ]
    for (const items of bad) expect((await createWork(items)).status).toBe(400)
    const prisma = getPrisma()
    expect(await prisma.work.count()).toBe(0)
    expect(await prisma.workItemTooth.count()).toBe(0)
  })

  it('omitted teeth stay; [] clears them; a failed edit changes nothing', async () => {
    const { body: work } = await createWork([
      { workCategoryId: canal, price: 200, quantity: 1, chartType: 'ADULT', teeth: ['16'] },
      { workCategoryId: filling, price: 50, quantity: 1, chartType: 'ADULT', teeth: ['16'] },
    ])
    // The same tooth on two items of one work.
    expect(teethOf(work)).toEqual([['16'], ['16']])

    const kept = await patchItems(work.id, [
      { workCategoryId: canal, price: 250, quantity: 1 },
      { workCategoryId: filling, price: 50, quantity: 1 },
    ])
    expect(kept.status).toBe(200)
    expect(teethOf(kept.body)).toEqual([['16'], ['16']])

    // The filling can't lose its teeth (REQUIRED): refused, nothing written.
    const refused = await patchItems(work.id, [
      { workCategoryId: canal, price: 999, quantity: 1, teeth: [] },
      { workCategoryId: filling, price: 50, quantity: 1, teeth: [] },
    ])
    expect(refused.status).toBe(400)
    const after = await request(app).get(`/api/v1/works/${work.id}`)
    expect(after.body.total).toBe(300)
    expect(teethOf(after.body)).toEqual([['16'], ['16']])

    const cleared = await patchItems(work.id, [
      { workCategoryId: canal, price: 250, quantity: 1, teeth: [] },
      { workCategoryId: filling, price: 50, quantity: 1 },
    ])
    expect(cleared.body.items[0]).toMatchObject({ teeth: [], chartType: null })
  })

  it('more teeth raise the total; remaining follows and can go negative', async () => {
    const { body: work } = await createWork([
      { workCategoryId: filling, price: 50, quantity: 1, chartType: 'ADULT', teeth: ['16', '26'] },
    ])
    await request(app)
      .post(`/api/v1/works/${work.id}/payments`)
      .send({ amount: 100, paidAt: today() })

    const more = await patchItems(work.id, [
      {
        workCategoryId: filling,
        price: 50,
        quantity: 1,
        chartType: 'ADULT',
        teeth: ['16', '26', '36'],
      },
    ])
    expect(more.body).toMatchObject({ total: 150, paid: 100, remaining: 50 })

    const fewer = await patchItems(work.id, [
      { workCategoryId: filling, price: 50, quantity: 1, chartType: 'ADULT', teeth: ['16'] },
    ])
    expect(fewer.body).toMatchObject({ total: 50, paid: 100, remaining: -50, balance: 'refund' })
  })

  it('category settings changes never alter existing items', async () => {
    const { body: work } = await createWork([
      { workCategoryId: cleaning, price: 30, quantity: 3 },
      { workCategoryId: canal, price: 200, quantity: 1, chartType: 'ADULT', teeth: ['16', '17'] },
    ])
    // Cleaning now needs teeth, per tooth; root canal no longer takes teeth.
    await request(app)
      .patch(`/api/v1/work-categories/${cleaning}`)
      .send({ toothSelection: 'REQUIRED', quantityMode: 'PER_TOOTH' })
      .expect(200)
    await request(app)
      .patch(`/api/v1/work-categories/${canal}`)
      .send({ toothSelection: 'NONE' })
      .expect(200)

    const read = await request(app).get(`/api/v1/works/${work.id}`)
    expect(read.body).toMatchObject({ total: 290 })

    // Saving the work unchanged keeps the old cleaning (no teeth, quantity 3) and the canal teeth.
    const saved = await patchItems(work.id, [
      { workCategoryId: cleaning, price: 30, quantity: 3, teeth: [] },
      { workCategoryId: canal, price: 200, quantity: 1, chartType: 'ADULT', teeth: ['16', '17'] },
    ])
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({ total: 290 })
    expect(saved.body.items[0]).toMatchObject({ quantity: 3, teeth: [] })
    expect(saved.body.items[1]).toMatchObject({ teeth: ['16', '17'] })
  })

  it('PER_TOOTH needs REQUIRED, also when only one of the two settings changes', async () => {
    await request(app)
      .patch(`/api/v1/work-categories/${canal}`)
      .send({ quantityMode: 'PER_TOOTH' })
      .expect(400)
    await request(app)
      .patch(`/api/v1/work-categories/${filling}`)
      .send({ toothSelection: 'OPTIONAL' })
      .expect(400)
  })

  it('a new work from an appointment checks its teeth too', async () => {
    const appointment = await request(app)
      .post('/api/v1/appointments')
      .send({ patientId, doctorId, date: today(), startTime: '10:00', endTime: '10:30' })
    expect(appointment.status).toBe(201)
    const visit = (items: Item[]) =>
      request(app)
        .post(`/api/v1/appointments/${appointment.body.id}/visits`)
        .send({ newWork: { items } })

    expect((await visit([{ workCategoryId: filling, price: 50, quantity: 1 }])).status).toBe(400)
    const ok = await visit([
      { workCategoryId: filling, price: 50, quantity: 1, chartType: 'MIXED', teeth: ['16', '55'] },
    ])
    expect(ok.status).toBe(201)
    expect(ok.body.work.items[0]).toMatchObject({ quantity: 2, teeth: ['16', '55'] })
  })

  it("lists a patient's treated teeth and one tooth's history; deletion rules unchanged", async () => {
    const { body: first } = await createWork([
      { workCategoryId: canal, price: 200, quantity: 1, chartType: 'ADULT', teeth: ['16'] },
    ])
    await createWork([
      { workCategoryId: filling, price: 50, quantity: 1, chartType: 'ADULT', teeth: ['16', '46'] },
    ])

    const teeth = await request(app).get(`/api/v1/works/teeth?patientId=${patientId}`)
    expect(teeth.body).toEqual({ patientId, teeth: ['16', '46'] })
    expect((await request(app).get('/api/v1/works/teeth?patientId=missing')).status).toBe(404)

    const history = await request(app).get(
      `/api/v1/works/teeth/history?patientId=${patientId}&tooth=16`,
    )
    expect(history.status).toBe(200)
    expect(history.body.meta.total).toBe(2)
    expect(
      history.body.data.map((e: { workCategory: { name: string } }) => e.workCategory.name),
    ).toEqual(['Filling', 'Root canal'])
    expect(history.body.data[0]).toMatchObject({ chartType: 'ADULT', doctor: { id: doctorId } })
    expect(
      (await request(app).get(`/api/v1/works/teeth/history?patientId=${patientId}&tooth=99`))
        .status,
    ).toBe(400)

    // A used category still can't be deleted; a work with payments still can't be deleted.
    expect((await request(app).delete(`/api/v1/work-categories/${canal}`)).status).toBe(409)
    await request(app)
      .post(`/api/v1/works/${first.id}/payments`)
      .send({ amount: 10, paidAt: today() })
    expect((await request(app).delete(`/api/v1/works/${first.id}`)).status).toBe(409)
    expect(await getPrisma().workItemTooth.count()).toBe(3)
  })
})
