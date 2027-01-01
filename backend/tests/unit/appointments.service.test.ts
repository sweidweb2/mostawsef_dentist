import { beforeEach, describe, expect, it } from 'vitest'

import { AppError } from '../../src/errors/app-error.js'
import type {
  AppointmentsRepository,
  SlotBusy,
} from '../../src/modules/appointments/appointments.repository.js'
import { createAppointmentsService } from '../../src/modules/appointments/appointments.service.js'
import type {
  Appointment,
  AppointmentWrite,
} from '../../src/modules/appointments/appointments.types.js'

const NOW = new Date(2026, 11, 22, 10, 0) // local 2026-12-22 10:00

/** In-memory repository: enough to exercise the service rules without a database. */
function fakeRepository() {
  const rows = new Map<string, Appointment>()
  let seq = 0
  const toRow = (id: string, input: AppointmentWrite): Appointment => ({
    id,
    ...input,
    patient: { id: input.patientId, fullName: 'Pat', fileNumber: 'F1' },
    doctor: { id: input.doctorId, name: 'Doc' },
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  })
  const settled: Array<{ date: string; time: string }> = []
  const created: Array<{ id: string; fullName: string; fileNumber: string | null }> = []
  /** Linked works per appointment id. */
  const visits = new Map<string, number>()
  /** Doctors deactivated after the service's own check, seen only under the write's lock. */
  const deactivatedMeanwhile = new Set<string>()
  /** Same rule as the repository's in-transaction `activeDoctor` check. */
  const inactive = (guard: { activeDoctor?: boolean } | undefined, doctorId: string) =>
    Boolean(guard?.activeDoctor) && (doctorId === 'd3' || deactivatedMeanwhile.has(doctorId))

  /** Same rule as the repository's in-transaction check. */
  const busy = (
    slot: { date: string; startTime: string; endTime: string },
    people: { patientId?: string; doctorId: string },
    excludeId?: string,
  ): SlotBusy | null => {
    const hits = [...rows.values()].filter(
      (r) =>
        r.id !== excludeId &&
        r.date === slot.date &&
        r.startTime < slot.endTime &&
        r.endTime > slot.startTime &&
        (r.status === 'PENDING' || r.status === 'COMPLETED'),
    )
    if (people.patientId && hits.some((r) => r.patientId === people.patientId)) {
      return 'patient-busy'
    }
    return hits.some((r) => r.doctorId === people.doctorId) ? 'doctor-busy' : null
  }

  const repo: AppointmentsRepository = {
    async findInRange(from, to) {
      return [...rows.values()].filter((r) => r.date >= from && r.date < to)
    },
    async findById(id) {
      return rows.get(id) ?? null
    },
    async create(input, guard) {
      if (inactive(guard, input.doctorId)) return 'doctor-inactive'
      const taken = guard?.checkSlot ? busy(input, input) : null
      if (taken) return taken
      const row = toRow(`a${++seq}`, input)
      rows.set(row.id, row)
      return row
    },
    async createWithNewPatient(patient, input, guard) {
      if (patient.fileNumber === 'TAKEN') {
        throw new AppError('PATIENT_FILE_NUMBER_TAKEN', 'taken', 409)
      }
      if (inactive(guard, input.doctorId)) return 'doctor-inactive'
      const taken = guard?.checkSlot ? busy(input, { doctorId: input.doctorId }) : null
      if (taken) return taken
      const patientId = `p-new-${++seq}`
      created.push({ id: patientId, ...patient })
      const row = { ...toRow(`a${++seq}`, { ...input, patientId }) }
      row.patient = { id: patientId, fullName: patient.fullName, fileNumber: patient.fileNumber }
      rows.set(row.id, row)
      return row
    },
    async update(id, plan) {
      const current = rows.get(id)
      if (!current) return null
      const { write, guard } = plan(current)
      if (guard?.noVisits && (visits.get(id) ?? 0) > 0) return { current, result: 'has-visits' }
      if (inactive(guard, write.doctorId)) return { current, result: 'doctor-inactive' }
      const taken = guard?.checkSlot ? busy(write, write, id) : null
      if (taken) return { current, result: taken }
      const row = toRow(id, write)
      rows.set(id, row)
      return { current, result: row }
    },
    async delete(id) {
      if (!rows.has(id)) return 'not-found'
      if ((visits.get(id) ?? 0) > 0) return 'has-visits'
      rows.delete(id)
      return 'deleted'
    },
    async completePastPending(now) {
      settled.push(now)
      return 0
    },
    async searchPatients() {
      return []
    },
    async listDoctors() {
      return []
    },
    async patientState(id) {
      if (id === 'p1' || id === 'p2') return 'active'
      return id === 'p3' ? 'inactive' : 'missing'
    },
    async doctorState(id) {
      if (id === 'd1' || id === 'd2') return 'active'
      return id === 'd3' ? 'inactive' : 'missing'
    },
  }
  return { repo, rows, settled, created, visits, deactivatedMeanwhile }
}

const base = { patientId: 'p1', doctorId: 'd1' }

async function expectAppError(promise: Promise<unknown>, status: number) {
  await expect(promise).rejects.toBeInstanceOf(AppError)
  await promise.catch((error: AppError) => expect(error.status).toBe(status))
}

describe('appointments service', () => {
  let fake: ReturnType<typeof fakeRepository>
  let service: ReturnType<typeof createAppointmentsService>

  beforeEach(() => {
    fake = fakeRepository()
    service = createAppointmentsService(fake.repo, () => NOW)
  })

  it('creates future appointments as PENDING and past ones as COMPLETED', async () => {
    const future = await service.create({
      ...base,
      date: '2026-12-23',
      startTime: '09:00',
      endTime: '09:30',
    })
    const past = await service.create({
      ...base,
      date: '2026-12-21',
      startTime: '09:00',
      endTime: '09:30',
    })
    expect(future.status).toBe('PENDING')
    expect(past.status).toBe('COMPLETED')
  })

  it('keeps an explicit status that fits the time, rejects one that does not', async () => {
    const missed = await service.create({
      ...base,
      date: '2026-12-21',
      startTime: '09:00',
      endTime: '09:30',
      status: 'MISSED',
    })
    expect(missed.status).toBe('MISSED')

    await expectAppError(
      service.create({
        ...base,
        date: '2026-12-23',
        startTime: '09:00',
        endTime: '09:30',
        status: 'COMPLETED',
      }),
      400,
    )
  })

  it('creates a new patient together with the appointment', async () => {
    const a = await service.create({
      doctorId: 'd1',
      date: '2026-12-23',
      startTime: '09:00',
      endTime: '09:30',
      newPatient: {
        fullName: 'New Person',
        fileNumber: 'F-9',
        phone: null,
        motherName: null,
        dateOfBirth: null,
        bloodType: null,
      },
    })
    expect(a).toMatchObject({
      status: 'PENDING',
      patient: { fullName: 'New Person', fileNumber: 'F-9' },
    })
    expect(fake.created).toHaveLength(1)
  })

  it('a taken file number is a 409 and creates nothing', async () => {
    await expectAppError(
      service.create({
        doctorId: 'd1',
        date: '2026-12-23',
        startTime: '09:00',
        endTime: '09:30',
        newPatient: {
          fullName: 'Dup',
          fileNumber: 'TAKEN',
          phone: null,
          motherName: null,
          dateOfBirth: null,
          bloodType: null,
        },
      }),
      409,
    )
    expect(fake.rows.size).toBe(0)
  })

  it('rejects unknown patients / doctors', async () => {
    await expectAppError(
      service.create({
        patientId: 'nope',
        doctorId: 'd1',
        date: '2026-12-23',
        startTime: '09:00',
        endTime: '09:30',
      }),
      400,
    )
  })

  it('an inactive doctor cannot be chosen for a new or moved appointment', async () => {
    const slot = { date: '2026-12-23', startTime: '09:00', endTime: '09:30' }
    await expectAppError(service.create({ ...slot, patientId: 'p1', doctorId: 'd3' }), 400)
    const a = await service.create({ ...base, ...slot })
    await expectAppError(service.update(a.id, { doctorId: 'd3' }), 400)
  })

  it('an inactive patient cannot get a new appointment, but keeps the ones they have', async () => {
    const slot = { date: '2026-12-23', startTime: '09:00', endTime: '09:30' }
    await expectAppError(service.create({ ...slot, patientId: 'p3', doctorId: 'd1' }), 400)
    await expectAppError(service.create({ ...slot, patientId: 'nope', doctorId: 'd1' }), 400)
    const a = await service.create({ ...base, ...slot })
    await expectAppError(service.update(a.id, { patientId: 'p3' }), 400)

    // Deactivated since: their appointment can still be edited and moved.
    fake.rows.set(a.id, { ...fake.rows.get(a.id)!, patientId: 'p3' })
    expect((await service.update(a.id, { patientId: 'p3', notes: 'x' })).notes).toBe('x')
    expect((await service.update(a.id, { date: '2026-12-24' })).date).toBe('2026-12-24')
  })

  it('a doctor deactivated after the check is refused under the lock (new or moved booking)', async () => {
    const slot = { date: '2026-12-24', startTime: '09:00', endTime: '09:30' }
    const a = await service.create({ ...base, ...slot })
    fake.deactivatedMeanwhile.add('d2')
    await expectAppError(service.create({ ...slot, patientId: 'p2', doctorId: 'd2' }), 400)
    await expectAppError(service.update(a.id, { doctorId: 'd2' }), 400)
    fake.deactivatedMeanwhile.add('d1')
    // Moving their appointment to a later time is refused; a note is still fine.
    await expectAppError(service.update(a.id, { date: '2026-12-25' }), 400)
    expect((await service.update(a.id, { notes: 'x' })).notes).toBe('x')
  })

  it("an inactive doctor's appointment can be edited but not moved to a time not started yet", async () => {
    const past = await service.create({
      ...base,
      date: '2026-12-21',
      startTime: '09:00',
      endTime: '09:30',
    })
    // The doctor has been deactivated since.
    fake.rows.set(past.id, { ...fake.rows.get(past.id)!, doctorId: 'd3' })

    expect((await service.update(past.id, { notes: 'done' })).notes).toBe('done')
    expect((await service.update(past.id, { date: '2026-12-20' })).date).toBe('2026-12-20')
    // Today, already started (now is 10:00): fine. Later today or tomorrow: refused.
    expect((await service.update(past.id, { date: '2026-12-22' })).date).toBe('2026-12-22')
    await expectAppError(service.update(past.id, { startTime: '10:30', endTime: '11:00' }), 400)
    await expectAppError(service.update(past.id, { date: '2026-12-23' }), 400)
  })

  it('moving recalculates the status (drag / resize)', async () => {
    const a = await service.create({
      ...base,
      date: '2026-12-21',
      startTime: '09:00',
      endTime: '09:30',
      status: 'MISSED',
    })

    // Moved within the past: stays MISSED.
    expect((await service.update(a.id, { date: '2026-12-20' })).status).toBe('MISSED')
    // Moved to the future: back to PENDING.
    expect((await service.update(a.id, { date: '2026-12-24' })).status).toBe('PENDING')
    // Moved back to the past (it is PENDING now): COMPLETED.
    expect((await service.update(a.id, { date: '2026-12-19' })).status).toBe('COMPLETED')
  })

  it('resizing keeps the date and validates the range', async () => {
    const a = await service.create({
      ...base,
      date: '2026-12-23',
      startTime: '09:00',
      endTime: '09:30',
    })
    const resized = await service.update(a.id, { endTime: '10:15' })
    expect(resized).toMatchObject({ startTime: '09:00', endTime: '10:15', status: 'PENDING' })

    await expectAppError(service.update(a.id, { endTime: '08:00' }), 400)
  })

  it('editing only notes keeps a CANCELLED future appointment cancelled', async () => {
    const a = await service.create({
      ...base,
      date: '2026-12-23',
      startTime: '09:00',
      endTime: '09:30',
      status: 'CANCELLED',
    })
    const edited = await service.update(a.id, { notes: 'called to cancel' })
    expect(edited).toMatchObject({ status: 'CANCELLED', notes: 'called to cancel' })
  })

  it('settles past pending visits before listing', async () => {
    await service.list({ from: '2026-12-21', to: '2026-12-28' })
    expect(fake.settled).toEqual([{ date: '2026-12-22', time: '10:00' }])
  })

  it('completePast settles against the local clock and returns the count', async () => {
    fake.repo.completePastPending = async (now) => {
      fake.settled.push(now)
      return 3
    }
    await expect(service.completePast()).resolves.toBe(3)
    expect(fake.settled).toEqual([{ date: '2026-12-22', time: '10:00' }])
  })

  it('404s on unknown ids for update and delete', async () => {
    await expectAppError(service.update('missing', { notes: 'x' }), 404)
    await expectAppError(service.remove('missing'), 404)
  })

  it('deletes', async () => {
    const a = await service.create({
      ...base,
      date: '2026-12-23',
      startTime: '09:00',
      endTime: '09:30',
    })
    await service.remove(a.id)
    expect(fake.rows.size).toBe(0)
  })

  it('refuses to change the patient or doctor while works are linked (409)', async () => {
    const slot = { date: '2026-12-23', startTime: '09:00', endTime: '09:30' }
    const linked = await service.create({ ...base, ...slot })
    fake.visits.set(linked.id, 1)
    await expectAppError(service.update(linked.id, { patientId: 'p2' }), 409)
    await expectAppError(service.update(linked.id, { doctorId: 'd2' }), 409)
    // Same patient again, or other fields, are still fine.
    await service.update(linked.id, { patientId: 'p1', doctorId: 'd1', notes: 'x' })

    const free = await service.create({ ...base, ...slot, startTime: '11:00', endTime: '11:30' })
    const moved = await service.update(free.id, { patientId: 'p2', doctorId: 'd2' })
    expect(moved).toMatchObject({ patientId: 'p2', doctorId: 'd2' })
  })

  describe('parallel edits of the same appointment', () => {
    /** The row this request read before another edit committed (what it saw at its start). */
    async function staleRead(id: string, change: Partial<Appointment>) {
      const seen = fake.rows.get(id)!
      fake.rows.set(id, { ...seen, ...change })
      fake.repo.findById = async () => seen
    }

    it('builds on the other edit instead of writing back what it read first', async () => {
      const a = await service.create({
        ...base,
        date: '2026-12-23',
        startTime: '09:00',
        endTime: '09:30',
      })
      await staleRead(a.id, { doctorId: 'd2', notes: 'from the other edit' })

      const moved = await service.update(a.id, { endTime: '10:00' })

      expect(moved).toMatchObject({
        endTime: '10:00',
        doctorId: 'd2',
        notes: 'from the other edit',
      })
    })

    it('judges "changes the doctor" against the current row (works linked meanwhile)', async () => {
      const a = await service.create({
        ...base,
        date: '2026-12-23',
        startTime: '09:00',
        endTime: '09:30',
      })
      // Meanwhile: the doctor became d2 and a d2 work was linked. This request still sees d1.
      await staleRead(a.id, { doctorId: 'd2' })
      fake.visits.set(a.id, 1)

      await expectAppError(service.update(a.id, { doctorId: 'd1' }), 409)
      expect(fake.rows.get(a.id)!.doctorId).toBe('d2')
    })
  })

  it('refuses to cancel or mark missed an appointment with linked works (409)', async () => {
    const past = { date: '2026-12-21', startTime: '09:00', endTime: '09:30' }
    const linked = await service.create({ ...base, ...past })
    fake.visits.set(linked.id, 1)
    await expectAppError(service.update(linked.id, { status: 'MISSED' }), 409)
    await expectAppError(service.update(linked.id, { status: 'CANCELLED' }), 409)
    // Other edits of a linked appointment are still fine.
    expect((await service.update(linked.id, { notes: 'x' })).status).toBe('COMPLETED')

    const free = await service.create({ ...base, ...past, startTime: '11:00', endTime: '11:30' })
    expect((await service.update(free.id, { status: 'MISSED' })).status).toBe('MISSED')
  })

  it('refuses to delete an appointment with linked works (409)', async () => {
    const slot = { date: '2026-12-23', startTime: '09:00', endTime: '09:30' }
    const linked = await service.create({ ...base, ...slot })
    fake.visits.set(linked.id, 2)
    await expectAppError(service.remove(linked.id), 409)
    expect(fake.rows.has(linked.id)).toBe(true)
  })

  it('refuses to double-book a patient or a doctor (409); touching edges are fine', async () => {
    const slot = { date: '2026-12-23', startTime: '09:00', endTime: '09:30' }
    const first = await service.create({ ...base, ...slot })

    const samePatient = {
      patientId: 'p1',
      doctorId: 'd2',
      ...slot,
      startTime: '09:15',
      endTime: '09:45',
    }
    await expect(service.create(samePatient)).rejects.toMatchObject({
      status: 409,
      code: 'APPOINTMENT_PATIENT_BUSY',
    })
    await expect(
      service.create({ ...slot, patientId: 'p2', doctorId: 'd1' }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'APPOINTMENT_DOCTOR_BUSY',
    })
    // Back to back is not an overlap.
    await service.create({ ...base, ...slot, startTime: '09:30', endTime: '10:00' })

    // A cancelled appointment frees its slot; reopening it into a taken slot is refused.
    await service.update(first.id, { status: 'CANCELLED' })
    const other = await service.create({ ...slot, patientId: 'p2', doctorId: 'd1' })
    await expect(service.update(first.id, { status: 'PENDING' })).rejects.toMatchObject({
      code: 'APPOINTMENT_DOCTOR_BUSY',
    })
    // Moving onto itself (same id) is never an overlap.
    await service.update(other.id, { endTime: '09:20' })
  })

  it('a cancelled appointment may share a slot', async () => {
    const slot = { date: '2026-12-23', startTime: '09:00', endTime: '09:30' }
    await service.create({ ...base, ...slot })
    const cancelled = await service.create({ ...base, ...slot, status: 'CANCELLED' })
    expect(cancelled.status).toBe('CANCELLED')
  })
})
