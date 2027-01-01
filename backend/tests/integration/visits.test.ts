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

  const newAppointment = async (
    status: 'COMPLETED' | 'CANCELLED' = 'COMPLETED',
    [startTime, endTime] = ['09:00', '09:30'],
  ) => {
    const res = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: yesterday,
      startTime,
      endTime,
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

  it('links an existing work and lists it as linked (not created here)', async () => {
    const workId = await newWork()
    const res = await request(app).post(visits()).send({ workId })
    expect(res.status).toBe(201)
    expect(res.body.work).toMatchObject({ id: workId, createdHere: false, appointmentCount: 1 })

    const list = await request(app).get(visits())
    expect(list.status).toBe(200)
    expect(
      list.body.works.map((w: { id: string; createdHere: boolean }) => [w.id, w.createdHere]),
    ).toEqual([[workId, false]])
  })

  it("creates the appointment's own work, its items done on the appointment's day", async () => {
    const res = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(125, 2)] } })
    expect(res.status).toBe(201)
    expect(res.body.work).toMatchObject({
      patientId,
      doctorId,
      total: 250,
      paid: 0,
      remaining: 250,
      createdHere: true,
    })
    // The appointment was yesterday: that is the day the items were done, not today.
    expect(res.body.work.items[0].addedOn).toBe(yesterday)
    const visit = await getPrisma().visit.findFirstOrThrow({ where: { appointmentId } })
    expect(visit.createdHere).toBe(true)
  })

  it('creates one work per appointment, a second only when asked as separate', async () => {
    const first = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(100)] } })
    expect(first.status).toBe(201)

    const second = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(50)] } })
    expect(second.status).toBe(409)
    expect(second.body.code).toBe('VISIT_WORK_EXISTS')
    expect(await getPrisma().work.count()).toBe(1)

    const separate = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(50)] }, separate: true })
    expect(separate.status).toBe(201)
    expect(separate.body.work.createdHere).toBe(true)

    // Linking existing works stays open.
    expect(
      (
        await request(app)
          .post(visits())
          .send({ workId: await newWork() })
      ).status,
    ).toBe(201)

    // Unlinking the visit's own works frees the appointment to create one again.
    await request(app).delete(`${visits()}/${first.body.work.id}`)
    await request(app).delete(`${visits()}/${separate.body.work.id}`)
    expect(
      (
        await request(app)
          .post(visits())
          .send({ newWork: { items: [item(10)] } })
      ).status,
    ).toBe(201)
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

    expect((await request(app).get(visits('missing'))).status).toBe(404)
  })

  it('deleting a linked work removes it from its appointments too', async () => {
    const workId = await newWork()
    const other = await newAppointment('COMPLETED', ['10:00', '10:30'])
    await request(app).post(visits()).send({ workId })
    await request(app).post(visits(other)).send({ workId })

    expect(
      (await request(app).delete(`/api/v1/works/${workId}`).query({ payments: 0, cents: 0 }))
        .status,
    ).toBe(204)
    expect((await request(app).get(visits())).body.works).toEqual([])
    expect((await request(app).get(visits(other))).body.works).toEqual([])
    // The appointments themselves stay.
    expect(
      await getPrisma().appointment.count({ where: { id: { in: [appointmentId, other] } } }),
    ).toBe(2)
    // Each removed link is in the activity log, like an unlink from the appointment.
    const unlinks = await getPrisma().activityLog.findMany({
      where: { action: 'visit.delete', entityId: { in: [appointmentId, other] } },
      select: { entityId: true, meta: true },
    })
    expect(unlinks.map((u) => u.entityId).sort()).toEqual([appointmentId, other].sort())
    expect(unlinks[0]?.meta).toMatchObject({ workId, reason: 'work-deleted' })
  })

  it('an inactive doctor or category is kept on old records but cannot be chosen anew', async () => {
    const workId = await newWork()
    await request(app).post(visits()).send({ workId })

    const doctor = await request(app).patch(`/api/v1/doctors/${doctorId}`).send({ isActive: false })
    expect(doctor.body.isActive).toBe(false)
    const category = await request(app)
      .patch(`/api/v1/work-categories/${categoryId}`)
      .send({ isActive: false })
    expect(category.body.isActive).toBe(false)

    // Not offered, and refused, for anything new.
    const lookups = await request(app).get('/api/v1/appointments/lookups/doctors')
    expect(lookups.body.data.map((d: { id: string }) => d.id)).not.toContain(doctorId)
    const appointment = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: yesterday,
      startTime: '11:00',
      endTime: '11:30',
    })
    expect(appointment.status).toBe(400)
    const work = await request(app)
      .post('/api/v1/works')
      .send({ patientId, doctorId, items: [item(100)] })
    expect(work.status).toBe(400)
    const fromAppointment = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(50)] } })
    expect(fromAppointment.status).toBe(400)

    // What already uses them can still be edited.
    const notes = await request(app)
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ notes: 'ok' })
    expect(notes.status).toBe(200)
    const items = await request(app)
      .patch(`/api/v1/works/${workId}`)
      .send({ items: [item(120)] })
    expect(items.status).toBe(200)
    expect(items.body.total).toBe(120)

    // Doctors list still shows them, marked inactive; with history they can't be deleted.
    const doctors = await request(app).get('/api/v1/doctors')
    expect(doctors.body.data).toContainEqual(
      expect.objectContaining({ id: doctorId, isActive: false }),
    )
    const blocked = await request(app).delete(`/api/v1/doctors/${doctorId}`)
    expect(blocked.status).toBe(409)
    expect(blocked.body.code).toBe('DOCTOR_IN_USE')

    // Active again: choosable again.
    await request(app).patch(`/api/v1/doctors/${doctorId}`).send({ isActive: true })
    await request(app).patch(`/api/v1/work-categories/${categoryId}`).send({ isActive: true })
    expect(
      (
        await request(app)
          .post('/api/v1/works')
          .send({ patientId, doctorId, items: [item(1)] })
      ).status,
    ).toBe(201)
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

  it('deactivating a doctor warns about upcoming appointments, then deletes them with their links', async () => {
    const tomorrow = dayKey(1)
    const upcoming = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: tomorrow,
      startTime: '10:00',
      endTime: '10:30',
    })
    expect(upcoming.status).toBe(201)
    const workId = await newWork()
    expect((await request(app).post(visits(upcoming.body.id)).send({ workId })).status).toBe(201)
    // A work planned in the upcoming appointment: its items are dated tomorrow.
    const planned = await request(app)
      .post(visits(upcoming.body.id))
      .send({ newWork: { items: [{ ...item(100), chartType: 'ADULT', teeth: ['16'] }] } })
    expect(planned.status).toBe(201)
    const plannedId = planned.body.work.id as string
    expect(await itemDays(plannedId)).toEqual({ [categoryId]: [tomorrow, tomorrow] })

    const count = await request(app).get(`/api/v1/doctors/${doctorId}/upcoming`)
    expect(count.body).toEqual({ count: 1 })

    const refused = await request(app)
      .patch(`/api/v1/doctors/${doctorId}`)
      .send({ isActive: false })
    expect(refused.status).toBe(409)
    expect(refused.body.code).toBe('DOCTOR_HAS_UPCOMING')

    const done = await request(app)
      .patch(`/api/v1/doctors/${doctorId}`)
      .send({ isActive: false, deleteUpcoming: true })
    expect(done.status).toBe(200)
    expect(done.body.isActive).toBe(false)
    const prisma = getPrisma()
    // The upcoming one and its link are gone; the past appointment, the work and its link stay.
    expect(await prisma.appointment.count({ where: { id: upcoming.body.id } })).toBe(0)
    expect(await prisma.appointment.count({ where: { id: appointmentId } })).toBe(1)
    expect(await prisma.work.count({ where: { id: workId } })).toBe(1)
    expect(await prisma.visit.count({ where: { workId } })).toBe(0)
    // The planned work stays, done today instead of on a day that won't come.
    expect(await itemDays(plannedId)).toEqual({ [categoryId]: [dayKey(0), dayKey(0)] })
    const timeline = await request(app).get(`/api/v1/works/${plannedId}/timeline`)
    expect(timeline.body.days.map((d: { date: string }) => d.date)).toEqual([dayKey(0)])

    // A doctor without upcoming appointments is simply deactivated.
    const other = await request(app)
      .patch(`/api/v1/doctors/${otherDoctorId}`)
      .send({ isActive: false })
    expect(other.status).toBe(200)
    // `deleteUpcoming` alone is not an update.
    expect(
      (await request(app).patch(`/api/v1/doctors/${doctorId}`).send({ deleteUpcoming: true }))
        .status,
    ).toBe(400)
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

  /** The work's items as stored: category → day done, and each tooth's day. */
  const itemDays = async (workId: string) => {
    const rows = await getPrisma().workItem.findMany({
      where: { workId },
      select: { workCategoryId: true, addedOn: true, teeth: { select: { addedOn: true } } },
    })
    const iso = (d: Date) => d.toISOString().slice(0, 10)
    return Object.fromEntries(
      rows.map((r) => [r.workCategoryId, [iso(r.addedOn), ...r.teeth.map((t) => iso(t.addedOn))]]),
    )
  }

  it("items added from an appointment's panel are done on the appointment's day", async () => {
    const created = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(100)] } })
    const workId = created.body.work.id as string
    const crown = (await getPrisma().workCategory.create({ data: { name: 'Crown', price: 50 } })).id
    const items = [item(100), { workCategoryId: crown, price: 50, quantity: 1 }]

    const res = await request(app).patch(`/api/v1/works/${workId}`).send({ items, appointmentId })
    expect(res.status).toBe(200)
    expect(await itemDays(workId)).toEqual({ [categoryId]: [yesterday], [crown]: [yesterday] })

    // Only an appointment the work is in.
    const other = await newAppointment('COMPLETED', ['11:00', '11:30'])
    const unlinked = await request(app)
      .patch(`/api/v1/works/${workId}`)
      .send({ items, appointmentId: other })
    expect(unlinked.status).toBe(400)
    // Alone it is not a change.
    const alone = await request(app).patch(`/api/v1/works/${workId}`).send({ appointmentId })
    expect(alone.status).toBe(400)
  })

  it("moving an appointment moves the day of the items done in it, and of no one else's", async () => {
    const created = await request(app)
      .post(visits())
      .send({
        newWork: {
          items: [{ ...item(100), chartType: 'ADULT', teeth: ['16'] }],
        },
      })
    const ownWork = created.body.work.id as string
    // Recorded today on the patient page, then linked: its items stay today's unless on the old day.
    const linkedWork = await newWork()
    expect((await request(app).post(visits()).send({ workId: linkedWork })).status).toBe(201)

    const earlier = dayKey(-3)
    const moved = await request(app)
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ date: earlier })
    expect(moved.status).toBe(200)
    expect(await itemDays(ownWork)).toEqual({ [categoryId]: [earlier, earlier] })
    expect(await itemDays(linkedWork)).toEqual({ [categoryId]: [dayKey(0)] })

    const timeline = await request(app).get(`/api/v1/works/${ownWork}/timeline`)
    expect(timeline.body.days.map((d: { date: string }) => d.date)).toEqual([earlier])
  })

  it('a work created in an appointment moves with it, even when linked to another that day', async () => {
    const created = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(100)] } })
    const ownWork = created.body.work.id as string
    const sameDay = await newAppointment('COMPLETED', ['11:00', '11:30'])
    expect((await request(app).post(visits(sameDay)).send({ workId: ownWork })).status).toBe(201)

    const earlier = dayKey(-3)
    const moved = await request(app)
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ date: earlier })
    expect(moved.status).toBe(200)
    expect(await itemDays(ownWork)).toEqual({ [categoryId]: [earlier] })
    const timeline = await request(app).get(`/api/v1/works/${ownWork}/timeline`)
    expect(timeline.body.days[0].date).toBe(earlier)
    expect(timeline.body.days[0].events[0]).toMatchObject({ kind: 'opened' })
    expect(timeline.body.days[0].events[0].items).toHaveLength(1)

    // Moving the one it was only linked to leaves its items alone (done in the other one).
    const later = await request(app)
      .patch(`/api/v1/appointments/${sameDay}`)
      .send({ date: dayKey(-2) })
    expect(later.status).toBe(200)
    expect(await itemDays(ownWork)).toEqual({ [categoryId]: [earlier] })
  })

  it('unlinking a work from an appointment that has not come dates its items today', async () => {
    const tomorrow = dayKey(1)
    const upcoming = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: tomorrow,
      startTime: '10:00',
      endTime: '10:30',
    })
    const planned = await request(app)
      .post(visits(upcoming.body.id))
      .send({ newWork: { items: [item(100)] } })
    const plannedId = planned.body.work.id as string
    expect(await itemDays(plannedId)).toEqual({ [categoryId]: [tomorrow] })

    expect((await request(app).delete(`${visits(upcoming.body.id)}/${plannedId}`)).status).toBe(204)
    expect(await itemDays(plannedId)).toEqual({ [categoryId]: [dayKey(0)] })

    // A past appointment keeps its day: the work was done then.
    const done = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(100)] } })
    const doneId = done.body.work.id as string
    expect((await request(app).delete(`${visits()}/${doneId}`)).status).toBe(204)
    expect(await itemDays(doneId)).toEqual({ [categoryId]: [yesterday] })
  })

  it("a refunded work's total can't rise above what stays paid", async () => {
    const workId = await newWork()
    const pay = (body: Record<string, unknown>) =>
      request(app).post(`/api/v1/works/${workId}/payments`).send(body)
    expect((await pay({ amount: 100, paidAt: yesterday })).status).toBe(201)
    // Lowered to 60: 40 is owed back, and given back.
    const patch = (price: number) =>
      request(app)
        .patch(`/api/v1/works/${workId}`)
        .send({ items: [item(price)] })
    expect((await patch(60)).status).toBe(200)
    expect((await pay({ type: 'REFUND', amount: 40, paidAt: yesterday })).status).toBe(201)

    const raised = await patch(90)
    expect(raised.status).toBe(409)
    expect(raised.body.code).toBe('WORK_TOTAL_ABOVE_REFUNDED')
    // Lowering (or keeping) still works.
    expect((await patch(50)).status).toBe(200)
    // Back up to what stays paid (60) is fine; above it is not.
    expect((await patch(60)).status).toBe(200)
    expect((await patch(61)).status).toBe(409)
  })

  it("counts a doctor's items in the month they were done, not when the work was recorded", async () => {
    const longAgo = dayKey(-40)
    const res = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: longAgo,
      startTime: '10:00',
      endTime: '10:30',
      status: 'COMPLETED',
    })
    const created = await request(app)
      .post(visits(res.body.id))
      .send({ newWork: { items: [item(100, 3)] } })
    expect(created.status).toBe(201)

    const stats = (month: string) =>
      request(app).get(`/api/v1/doctors/${doctorId}/work-stats`).query({ month })
    const then = await stats(longAgo.slice(0, 7))
    expect(then.body.data).toEqual([
      { workCategoryId: categoryId, name: 'Filling', quantity: 3, works: 1 },
    ])
    expect((await stats(dayKey(0).slice(0, 7))).body.data).toEqual([])
  })

  it('counts teeth added to an older item in the month they were added', async () => {
    const longAgo = dayKey(-40)
    const res = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: longAgo,
      startTime: '10:00',
      endTime: '10:30',
      status: 'COMPLETED',
    })
    const teeth = (codes: string[]) => ({
      ...item(100, codes.length),
      chartType: 'ADULT',
      teeth: codes,
    })
    const created = await request(app)
      .post(visits(res.body.id))
      .send({ newWork: { items: [teeth(['16', '17'])] } })
    expect(created.status).toBe(201)
    // Three more teeth today, from the patient page.
    const more = await request(app)
      .patch(`/api/v1/works/${created.body.work.id}`)
      .send({ items: [teeth(['16', '17', '26', '27', '36'])] })
    expect(more.status).toBe(200)

    const stats = (month: string) =>
      request(app).get(`/api/v1/doctors/${doctorId}/work-stats`).query({ month })
    expect((await stats(longAgo.slice(0, 7))).body.data).toEqual([
      { workCategoryId: categoryId, name: 'Filling', quantity: 2, works: 1 },
    ])
    expect((await stats(dayKey(0).slice(0, 7))).body.data).toEqual([
      { workCategoryId: categoryId, name: 'Filling', quantity: 3, works: 1 },
    ])
  })

  it(`rows restored from a backup older than "addedOn" get their work's day`, async () => {
    const prisma = getPrisma()
    const workId = await newWork()
    const work = await prisma.work.findUniqueOrThrow({ where: { id: workId } })
    const crown = (await prisma.workCategory.create({ data: { name: 'Crown', price: 50 } })).id
    // As a restore writes them: only the columns the old backup had.
    await prisma.$executeRaw`
      INSERT INTO "work_items" ("id", "workId", "workCategoryId", "price", "quantity", "chartType")
      VALUES ('restored-item', ${workId}, ${crown}, 50, 1, 'ADULT')`
    await prisma.$executeRaw`
      INSERT INTO "work_item_teeth" ("id", "workItemId", "toothCode")
      VALUES ('restored-tooth', 'restored-item', '16')`
    const [expected] = await prisma.$queryRaw<{ day: string }[]>`
      SELECT to_char((${work.createdAt}::timestamp AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day`
    expect((await itemDays(workId))[crown]).toEqual([expected!.day, expected!.day])
  })

  it('an inactive patient gets no new works or upcoming appointments; deactivation waits for them', async () => {
    const tomorrow = dayKey(1)
    const upcoming = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: tomorrow,
      startTime: '09:00',
      endTime: '09:30',
    })
    expect(upcoming.status).toBe(201)

    // A cancelled upcoming one doesn't block the deactivation…
    const cancelled = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: tomorrow,
      startTime: '12:00',
      endTime: '12:30',
      status: 'CANCELLED',
    })
    expect(cancelled.status).toBe(201)

    const deactivate = () =>
      request(app).patch(`/api/v1/patients/${patientId}`).send({ isActive: false })
    const refused = await deactivate()
    expect(refused.status).toBe(409)
    expect(refused.body.code).toBe('PATIENT_HAS_UPCOMING')

    expect((await request(app).delete(`/api/v1/appointments/${upcoming.body.id}`)).status).toBe(204)
    expect((await deactivate()).status).toBe(200)

    const work = await request(app)
      .post('/api/v1/works')
      .send({ patientId, doctorId, items: [item(100)] })
    expect(work.status).toBe(400)
    const booked = await request(app).post('/api/v1/appointments').send({
      patientId,
      doctorId,
      date: tomorrow,
      startTime: '10:00',
      endTime: '10:30',
    })
    expect(booked.status).toBe(400)
    // What took place stays recordable: yesterday's appointment still gets its work.
    const recorded = await request(app)
      .post(visits())
      .send({ newWork: { items: [item(100)] } })
    expect(recorded.status).toBe(201)
    // …but it can't be made pending again while they are inactive.
    const reopened = await request(app)
      .patch(`/api/v1/appointments/${cancelled.body.id}`)
      .send({ status: 'PENDING' })
    expect(reopened.status).toBe(400)
    expect(reopened.body.message).toBe('This patient is inactive')
    // Their old appointment can't be moved to a later time either.
    const later = await request(app)
      .patch(`/api/v1/appointments/${appointmentId}`)
      .send({ date: tomorrow })
    expect(later.status).toBe(400)
  })
})
