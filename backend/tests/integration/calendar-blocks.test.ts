import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createApp } from '../../src/app.js'
import { getPrisma } from '../../src/database/prisma.js'
import { loadTestConfig } from '../helpers/test-config.js'
import { canConnectToDatabase, disconnectPrisma, migrateTestDatabase } from '../helpers/test-db.js'

const hasDb = await canConnectToDatabase()

describe.skipIf(!hasDb)('calendar blocks API (integration)', () => {
  const config = loadTestConfig({ DATABASE_URL: process.env.DATABASE_URL })
  const app = createApp({ config })
  let doctorId = ''

  beforeAll(async () => {
    await migrateTestDatabase()
  }, 60_000)

  beforeEach(async () => {
    const prisma = getPrisma()
    await prisma.calendarBlock.deleteMany()
    doctorId = (await prisma.doctor.create({ data: { name: 'Dr. Blocks' } })).id
  })

  afterAll(async () => {
    const prisma = getPrisma()
    await prisma.calendarBlock.deleteMany()
    await prisma.doctor.deleteMany({ where: { name: 'Dr. Blocks' } })
    await disconnectPrisma()
  })

  const list = (from: string, to: string) =>
    request(app).get(`/api/v1/calendar-blocks?from=${from}&to=${to}`).expect(200)
  const daysOf = (res: request.Response) => (res.body.data as { date: string }[]).map((o) => o.date)

  it('creates a repeating block and lists its days of the range (weekend: Fri + Sat)', async () => {
    const created = await request(app)
      .post('/api/v1/calendar-blocks')
      .send({
        kind: 'UNAVAILABLE',
        title: 'Weekend',
        doctorId,
        date: '2026-12-01',
        startTime: '00:00',
        endTime: '23:59',
        repeat: 'WEEKLY',
        weekDays: [6, 5],
      })
      .expect(201)
    expect(created.body).toMatchObject({
      kind: 'UNAVAILABLE',
      title: 'Weekend',
      doctor: { id: doctorId, name: 'Dr. Blocks' },
      weekDays: [5, 6],
      repeatUntil: null,
      skipDates: [],
    })
    const res = await list('2026-12-20', '2026-12-28')
    expect(daysOf(res)).toEqual(['2026-12-25', '2026-12-26'])
    expect(res.body.data[0].block.id).toBe(created.body.id)
  })

  it("lists a doctor's own blocks and the whole clinic's, not another doctor's", async () => {
    const prisma = getPrisma()
    const otherId = (await prisma.doctor.create({ data: { name: 'Dr. Blocks' } })).id
    const post = (body: Record<string, unknown>) =>
      request(app)
        .post('/api/v1/calendar-blocks')
        .send({ date: '2027-02-01', startTime: '09:00', endTime: '10:00', ...body })
        .expect(201)
    const { body: own } = await post({ doctorId, title: 'Own' })
    const { body: clinic } = await post({ title: 'Clinic' })
    await post({ doctorId: otherId, title: 'Other' })

    const ids = (res: request.Response) =>
      (res.body.data as { block: { id: string } }[]).map((o) => o.block.id).sort()
    expect(ids(await list('2027-02-01', '2027-02-02'))).toHaveLength(3)
    const mine = await request(app)
      .get('/api/v1/calendar-blocks')
      .query({ from: '2027-02-01', to: '2027-02-02', doctorId })
      .expect(200)
    expect(ids(mine)).toEqual([own.id, clinic.id].sort())
  })

  it('splits a series on "only this" and "this and following", and deletes one day', async () => {
    const { body: block } = await request(app)
      .post('/api/v1/calendar-blocks')
      .send({ date: '2027-01-01', startTime: '13:00', endTime: '14:00', repeat: 'DAILY' })
      .expect(201)
    expect(block).toMatchObject({ kind: 'FREE', title: null, doctor: null })

    const one = await request(app)
      .patch(`/api/v1/calendar-blocks/${block.id}`)
      .send({ scope: 'this', occurrenceDate: '2027-01-02', startTime: '15:00', endTime: '16:00' })
      .expect(200)
    expect(one.body).toMatchObject({ repeat: 'NONE', date: '2027-01-02', startTime: '15:00' })

    const next = await request(app)
      .patch(`/api/v1/calendar-blocks/${block.id}`)
      .send({ scope: 'following', occurrenceDate: '2027-01-04', title: 'Later' })
      .expect(200)
    expect(next.body).toMatchObject({ date: '2027-01-04', title: 'Later', repeat: 'DAILY' })

    await request(app)
      .delete(`/api/v1/calendar-blocks/${next.body.id}?scope=this&date=2027-01-05`)
      .expect(204)

    const res = await list('2027-01-01', '2027-01-07')
    const shown = (res.body.data as { date: string; block: { startTime: string } }[]).map(
      (o) => `${o.date} ${o.block.startTime}`,
    )
    expect(shown).toEqual([
      '2027-01-01 13:00',
      '2027-01-02 15:00',
      '2027-01-03 13:00',
      '2027-01-04 13:00',
      '2027-01-06 13:00',
    ])
  })

  it('validates input, and deleting the doctor deletes their blocks', async () => {
    const bad = (body: Record<string, unknown>) =>
      request(app)
        .post('/api/v1/calendar-blocks')
        .send({ date: '2027-02-01', startTime: '10:00', endTime: '11:00', ...body })
    expect((await bad({ endTime: '09:00' })).status).toBe(400)
    expect((await bad({ repeat: 'WEEKLY', weekDays: [] })).status).toBe(400)
    expect((await bad({ weekDays: [7] })).status).toBe(400)
    expect((await bad({ doctorId: 'missing' })).status).toBe(400)
    expect((await bad({ date: '9999-12-31' })).status).toBe(400)
    expect((await bad({ repeat: 'DAILY', repeatUntil: '2200-01-01' })).status).toBe(400)
    expect(
      (await request(app).get('/api/v1/calendar-blocks?from=2027-01-01&to=2027-06-01')).status,
    ).toBe(400)
    expect((await request(app).delete('/api/v1/calendar-blocks/x?scope=this')).status).toBe(400)

    await bad({ doctorId }).expect(201)
    // An inactive doctor's blocks are hidden, and they can't be chosen for a new one.
    const shown = async () => daysOf(await list('2027-02-01', '2027-02-02'))
    expect(await shown()).toEqual(['2027-02-01'])
    await getPrisma().doctor.update({ where: { id: doctorId }, data: { isActive: false } })
    expect(await shown()).toEqual([])
    expect((await bad({ doctorId })).status).toBe(400)
    await getPrisma().doctor.update({ where: { id: doctorId }, data: { isActive: true } })
    expect(await shown()).toEqual(['2027-02-01'])
    await request(app).delete(`/api/v1/doctors/${doctorId}`).expect(204)
    expect(await getPrisma().calendarBlock.count()).toBe(0)
  })
})
