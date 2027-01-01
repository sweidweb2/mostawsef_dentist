import {
  containsText,
  fromDbDate,
  fromDbTime,
  hasPrismaCode,
  prisma,
  PrismaErrorCodes,
  toDbDate,
  toDbTime,
} from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { lockActiveDoctor } from '../doctors/index.js'
import { fileNumberTaken, lockActivePatient, newPatientData } from '../patients/index.js'
import { lockAppointment } from './appointments.lock.js'
import type { NewPatientBody } from './appointments.schema.js'
import type {
  Appointment,
  AppointmentWrite,
  DoctorOption,
  PatientOption,
} from './appointments.types.js'

/** Statuses that keep their time slot busy (a cancelled or missed one frees it). */
const SLOT_HOLDING_STATUSES = ['PENDING', 'COMPLETED'] as const

const include = {
  patient: { select: { id: true, fullName: true, fileNumber: true } },
  doctor: { select: { id: true, name: true } },
} satisfies Prisma.AppointmentInclude

type Row = Prisma.AppointmentGetPayload<{ include: typeof include }>

function toAppointment(row: Row): Appointment {
  return {
    id: row.id,
    date: fromDbDate(row.date),
    startTime: fromDbTime(row.startTime),
    endTime: fromDbTime(row.endTime),
    status: row.status,
    notes: row.notes,
    patientId: row.patientId,
    doctorId: row.doctorId,
    patient: row.patient,
    doctor: row.doctor,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** The slot, status and notes columns (the references are written by the caller). */
function toSlotData(input: Omit<AppointmentWrite, 'patientId' | 'doctorId'>) {
  return {
    date: toDbDate(input.date),
    startTime: toDbTime(input.startTime),
    endTime: toDbTime(input.endTime),
    status: input.status,
    notes: input.notes,
  }
}

function toData(input: AppointmentWrite) {
  return { ...toSlotData(input), patientId: input.patientId, doctorId: input.doctorId }
}

/** The write would double-book the patient or the doctor (see `checkSlot`). */
export type SlotBusy = 'patient-busy' | 'doctor-busy'

/** Why a guarded write was refused (see `WriteGuard`). */
export type WriteRefusal = SlotBusy | 'doctor-inactive' | 'patient-inactive'

/**
 * - `checkSlot`: refuse the write when the patient or the doctor already has a slot-holding
 *   appointment overlapping it. Checked and written in one transaction, under a lock per day, so
 *   two parallel bookings of the same time can't both pass.
 * - `activeDoctor`: refuse it (`'doctor-inactive'`) unless the doctor is active, checked under a
 *   share lock on the doctor — a deactivation running at the same moment either waits for this
 *   write (and then deletes the upcoming appointment with the others) or is seen by it.
 * - `activePatient`: the same for the patient (`'patient-inactive'`) — a deactivation running at
 *   the same moment either waits for this write (and then refuses: they have an upcoming
 *   appointment) or is seen by it.
 */
type WriteGuard = { checkSlot?: boolean; activeDoctor?: boolean; activePatient?: boolean }

/** What an update writes, decided from the row as it is under the lock. */
export type UpdatePlan = { write: AppointmentWrite; guard?: { noVisits?: boolean } & WriteGuard }

export type AppointmentsRepository = {
  /** Appointments with `from <= date < to`, ordered by start. */
  /** `[from, to)`; only `doctorId`'s when given. */
  findInRange: (from: string, to: string, doctorId?: string) => Promise<Appointment[]>
  findById: (id: string) => Promise<Appointment | null>
  create: (input: AppointmentWrite, guard?: WriteGuard) => Promise<Appointment | WriteRefusal>
  /**
   * Creates the patient, then the appointment for them — one transaction, so both or neither.
   * `'file-number-taken'` when another patient already has the file number (any letter case).
   */
  createWithNewPatient: (
    patient: NewPatientBody,
    input: Omit<AppointmentWrite, 'patientId'>,
    guard?: WriteGuard,
  ) => Promise<Appointment | 'file-number-taken' | WriteRefusal>
  /**
   * Locks the row, reads it, and lets `plan` decide the write from that current row — so two
   * parallel edits queue up and the second one builds on the first instead of overwriting it.
   * `plan` may throw (validation) to write nothing. null when the row no longer exists. With
   * `noVisits` the write is refused (`'has-visits'`) when works are linked — a parallel link waits
   * on the same lock. `current` is the row as it was just before the write. `lockDoctorIds` are
   * share-locked before the appointment (always in that order, so it can't deadlock with a
   * deactivation, which locks the doctor, then their appointments).
   */
  update: (
    id: string,
    plan: (current: Appointment) => UpdatePlan,
    lockDoctorIds?: string[],
  ) => Promise<{ current: Appointment; result: Appointment | 'has-visits' | WriteRefusal } | null>
  /** Refused (`'has-visits'`) while works are linked: the link is the record of what was done. */
  delete: (id: string) => Promise<'deleted' | 'not-found' | 'has-visits'>
  /** PENDING visits whose end is at or before `now` (local wall clock) → COMPLETED. */
  completePastPending: (now: { date: string; time: string }) => Promise<number>
  /**
   * Up to `limit` active patients matching name / file number / phone (all when `search` is
   * empty). Inactive patients can't get new appointments, so they aren't offered.
   */
  searchPatients: (search: string, limit: number) => Promise<PatientOption[]>
  listDoctors: () => Promise<DoctorOption[]>
  /** Whether the patient exists, and whether they can still get new appointments. */
  patientState: (id: string) => Promise<'missing' | 'inactive' | 'active'>
  /** Whether the doctor exists, and whether they can still take new appointments. */
  doctorState: (id: string) => Promise<'missing' | 'inactive' | 'active'>
}

/**
 * Who is already busy during the slot: the patient (another appointment of theirs overlaps it),
 * else the doctor, else null. Cancelled and missed appointments don't hold their slot.
 * `excludeId` = the appointment being edited. Takes the day's lock first (until the transaction
 * ends), so a parallel booking of the same day waits for this one to be written.
 */
async function slotBusyTx(
  tx: Prisma.TransactionClient,
  slot: { date: string; startTime: string; endTime: string },
  people: { patientId?: string; doctorId: string },
  excludeId?: string,
): Promise<SlotBusy | null> {
  const lockKey = `appointment-day:${slot.date}`
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${lockKey}::text))`
  const rows = await tx.appointment.findMany({
    where: {
      date: toDbDate(slot.date),
      startTime: { lt: toDbTime(slot.endTime) },
      endTime: { gt: toDbTime(slot.startTime) },
      status: { in: [...SLOT_HOLDING_STATUSES] },
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: [
        { doctorId: people.doctorId },
        ...(people.patientId ? [{ patientId: people.patientId }] : []),
      ],
    },
    select: { patientId: true },
    take: 20,
  })
  if (rows.length === 0) return null
  return people.patientId && rows.some((row) => row.patientId === people.patientId)
    ? 'patient-busy'
    : 'doctor-busy'
}

/**
 * Applies `guard` inside the write's transaction: the refusal, or null to go on writing.
 * `lockedDoctors` = doctors already share-locked in this transaction and whether they are active
 * (their state can't change while the lock is held, so they aren't read again).
 */
async function guardTx(
  tx: Prisma.TransactionClient,
  guard: WriteGuard | undefined,
  slot: { date: string; startTime: string; endTime: string },
  people: { patientId?: string; doctorId: string },
  excludeId?: string,
  lockedDoctors?: ReadonlyMap<string, boolean>,
): Promise<WriteRefusal | null> {
  if (guard?.activeDoctor) {
    const isActive =
      lockedDoctors?.get(people.doctorId) ?? (await lockActiveDoctor(tx, people.doctorId))
    if (!isActive) return 'doctor-inactive'
  }
  if (guard?.activePatient && people.patientId) {
    if (!(await lockActivePatient(tx, people.patientId))) return 'patient-inactive'
  }
  return guard?.checkSlot ? slotBusyTx(tx, slot, people, excludeId) : null
}

/**
 * The appointment moved from `from` to `to` (`YYYY-MM-DD`): the items and teeth of its works that
 * were done on its old day move with it, so what the works say was done in the appointment keeps
 * the appointment's date. A work also linked to another appointment on the old day keeps that day
 * (it may have been done there). Other days of the works are left as they are. The works' rows
 * are locked first (after the appointment's, the order a link takes them), so a parallel item
 * edit waits.
 */
async function moveWorkDaysTx(
  tx: Prisma.TransactionClient,
  appointmentId: string,
  from: string,
  to: string,
) {
  const works = await tx.$queryRaw<{ id: string }[]>`
    SELECT w."id" FROM "works" w
    JOIN "visits" v ON v."workId" = w."id" AND v."appointmentId" = ${appointmentId}
    WHERE NOT EXISTS (
      SELECT 1 FROM "visits" o JOIN "appointments" a ON a."id" = o."appointmentId"
      WHERE o."workId" = w."id" AND o."appointmentId" <> ${appointmentId}
        AND a."date" = ${from}::date
    )
    ORDER BY w."id"
    FOR UPDATE OF w`
  if (works.length === 0) return
  const ids = works.map((work) => work.id)
  await tx.$executeRaw`
    UPDATE "work_item_teeth" t SET "addedOn" = ${to}::date
    FROM "work_items" i
    WHERE t."workItemId" = i."id" AND i."workId" = ANY(${ids}) AND t."addedOn" = ${from}::date`
  await tx.$executeRaw`
    UPDATE "work_items" SET "addedOn" = ${to}::date
    WHERE "workId" = ANY(${ids}) AND "addedOn" = ${from}::date`
}

export function createAppointmentsRepository(): AppointmentsRepository {
  return {
    async findInRange(from, to, doctorId) {
      const rows = await prisma.appointment.findMany({
        where: { date: { gte: toDbDate(from), lt: toDbDate(to) }, doctorId },
        include,
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      })
      return rows.map(toAppointment)
    },
    async findById(id) {
      const row = await prisma.appointment.findUnique({ where: { id }, include })
      return row ? toAppointment(row) : null
    },
    async create(input, guard) {
      return prisma.$transaction(async (tx) => {
        const refused = await guardTx(tx, guard, input, input)
        if (refused) return refused
        const row = await tx.appointment.create({ data: toData(input), include })
        return toAppointment(row)
      })
    },
    async createWithNewPatient(patient, input, guard) {
      try {
        return await prisma.$transaction(async (tx) => {
          if (patient.fileNumber && (await fileNumberTaken(tx, patient.fileNumber)))
            return 'file-number-taken' as const
          // A new patient has no other appointment: only the doctor can be busy.
          const refused = await guardTx(tx, guard, input, { doctorId: input.doctorId })
          if (refused) return refused
          const row = await tx.appointment.create({
            data: {
              ...toSlotData(input),
              doctor: { connect: { id: input.doctorId } },
              patient: { create: newPatientData(patient) },
            },
            include,
          })
          return toAppointment(row)
        })
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.UNIQUE)) return 'file-number-taken'
        throw error
      }
    },
    async update(id, plan, lockDoctorIds = []) {
      return prisma.$transaction(async (tx) => {
        const lockedDoctors = new Map<string, boolean>()
        for (const doctorId of [...new Set(lockDoctorIds)].sort()) {
          lockedDoctors.set(doctorId, await lockActiveDoctor(tx, doctorId))
        }
        if (!(await lockAppointment(tx, id))) return null
        const current = toAppointment(
          await tx.appointment.findUniqueOrThrow({ where: { id }, include }),
        )
        const { write, guard } = plan(current)
        if (guard?.noVisits && (await tx.visit.count({ where: { appointmentId: id } })) > 0) {
          return { current, result: 'has-visits' as const }
        }
        const refused = await guardTx(tx, guard, write, write, id, lockedDoctors)
        if (refused) return { current, result: refused }
        const row = await tx.appointment.update({ where: { id }, data: toData(write), include })
        if (write.date !== current.date) await moveWorkDaysTx(tx, id, current.date, write.date)
        return { current, result: toAppointment(row) }
      })
    },
    async delete(id) {
      return prisma.$transaction(async (tx) => {
        if (!(await lockAppointment(tx, id))) return 'not-found' as const
        if ((await tx.visit.count({ where: { appointmentId: id } })) > 0) {
          return 'has-visits' as const
        }
        await tx.appointment.delete({ where: { id } })
        return 'deleted' as const
      })
    },
    async completePastPending(now) {
      const { count } = await prisma.appointment.updateMany({
        where: {
          status: 'PENDING',
          OR: [
            { date: { lt: toDbDate(now.date) } },
            { date: toDbDate(now.date), endTime: { lte: toDbTime(now.time) } },
          ],
        },
        data: { status: 'COMPLETED' },
      })
      return count
    },
    async searchPatients(search, limit) {
      const contains = containsText(search)
      return prisma.patient.findMany({
        where: {
          isActive: true,
          ...(search
            ? { OR: [{ fullName: contains }, { fileNumber: contains }, { phone: contains }] }
            : {}),
        },
        select: { id: true, fullName: true, fileNumber: true, phone: true },
        orderBy: { fullName: 'asc' },
        take: limit,
      })
    },
    // Only active doctors are offered for new appointments.
    async listDoctors() {
      return prisma.doctor.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      })
    },
    async patientState(id) {
      const patient = await prisma.patient.findUnique({ where: { id }, select: { isActive: true } })
      if (!patient) return 'missing'
      return patient.isActive ? 'active' : 'inactive'
    },
    async doctorState(id) {
      const doctor = await prisma.doctor.findUnique({ where: { id }, select: { isActive: true } })
      if (!doctor) return 'missing'
      return doctor.isActive ? 'active' : 'inactive'
    },
  }
}
