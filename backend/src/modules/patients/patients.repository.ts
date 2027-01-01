import {
  containsText,
  fromDbDate,
  fromDbTime,
  hasPrismaCode,
  pageArgs,
  prisma,
  PrismaErrorCodes,
  toDbDate,
  toDbTime,
} from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type {
  ListPatientsQuery,
  ListPatientVisitsQuery,
  PatientFields,
  PatientSort,
  UpdatePatientBody,
} from './patients.schema.js'
import type {
  AppointmentStatus,
  Patient,
  PatientBalance,
  PatientListItem,
  PatientVisit,
} from './patients.types.js'

const select = {
  id: true,
  fullName: true,
  fileNumber: true,
  phone: true,
  motherName: true,
  dateOfBirth: true,
  bloodType: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PatientSelect

type Row = Prisma.PatientGetPayload<{ select: typeof select }>

const toPatient = (row: Row): Patient => ({
  id: row.id,
  fullName: row.fullName,
  fileNumber: row.fileNumber,
  phone: row.phone,
  motherName: row.motherName,
  dateOfBirth: row.dateOfBirth ? fromDbDate(row.dateOfBirth) : null,
  bloodType: row.bloodType,
  isActive: row.isActive,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

const ORDER_BY: Record<
  Exclude<PatientSort, 'fileNumber'>,
  Prisma.PatientOrderByWithRelationInput[]
> = {
  name: [{ fullName: 'asc' }, { id: 'asc' }],
  newest: [{ createdAt: 'desc' }, { id: 'asc' }],
  oldest: [{ createdAt: 'asc' }, { id: 'asc' }],
}

/** File numbers in paper order: numbers by value (`9` before `10`, `F-9` before `F-10`). */
const fileNumberOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

/**
 * One page of the matching patients' ids in file-number order. The database sorts text letter by
 * letter (`10` before `9`), so the ids and file numbers are sorted here — two short columns, one
 * row per patient of the clinic.
 */
async function idsByFileNumber(
  where: Prisma.PatientWhereInput,
  query: { page: number; limit: number },
): Promise<string[]> {
  const rows = await prisma.patient.findMany({ where, select: { id: true, fileNumber: true } })
  // Patients without a file number come last, by id like the ties.
  const byFile = (a: string | null, b: string | null) =>
    a === null || b === null
      ? Number(a === null) - Number(b === null)
      : fileNumberOrder.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0)
  rows.sort(
    (a, b) => byFile(a.fileNumber, b.fileNumber) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
  const { skip, take } = pageArgs(query)
  return rows.slice(skip, skip + take).map((row) => row.id)
}

/** A page of patient rows (with their completed-visit count) in the query's order. */
async function pageRows(where: Prisma.PatientWhereInput, query: ListPatientsQuery) {
  const rowSelect = {
    ...select,
    _count: { select: { appointments: { where: { status: 'COMPLETED' as const } } } },
  }
  if (query.sort !== 'fileNumber') {
    return prisma.patient.findMany({
      where,
      select: rowSelect,
      orderBy: ORDER_BY[query.sort],
      ...pageArgs(query),
    })
  }
  const ids = await idsByFileNumber(where, query)
  const rows = await prisma.patient.findMany({ where: { id: { in: ids } }, select: rowSelect })
  const position = new Map(ids.map((id, i) => [id, i]))
  return rows.sort((a, b) => position.get(a.id)! - position.get(b.id)!)
}

/** Every word must appear somewhere in the column (any order, case-insensitive). */
const allWords = (field: 'fullName' | 'motherName', value: string): Prisma.PatientWhereInput[] =>
  value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({ [field]: containsText(word) }))

/** Lookup fields + status of the patients table → Prisma `where` (all given fields AND-ed). */
export function patientsWhere(
  query: Partial<
    Pick<ListPatientsQuery, 'fullName' | 'motherName' | 'phone' | 'dateOfBirth' | 'status'>
  >,
): Prisma.PatientWhereInput {
  const and: Prisma.PatientWhereInput[] = []
  if (query.status === 'active') and.push({ isActive: true })
  if (query.status === 'inactive') and.push({ isActive: false })
  if (query.fullName) and.push(...allWords('fullName', query.fullName))
  if (query.motherName) and.push(...allWords('motherName', query.motherName))
  if (query.phone) and.push({ phone: containsText(query.phone) })
  if (query.dateOfBirth) and.push({ dateOfBirth: toDbDate(query.dateOfBirth) })
  return and.length > 0 ? { AND: and } : {}
}

export type VisitStats = {
  byStatus: Partial<Record<AppointmentStatus, number>>
  firstCompleted: string | null
  lastCompleted: string | null
  nextPending: string | null
}

/**
 * Money owed per patient, summed over their works: `due` from positive `remaining`, `refund`
 * from negative ones (as a positive amount). Patients without such works are absent.
 */
async function balancesOf(patientIds: string[]): Promise<Map<string, PatientBalance>> {
  const balances = new Map<string, PatientBalance>()
  if (patientIds.length === 0) return balances
  // One aggregate for both sides; sums as text so they keep their exact 2 decimals.
  const rows = await prisma.$queryRaw<{ patientId: string; due: string; refund: string }[]>`
    SELECT "patientId",
           SUM(GREATEST("remaining", 0))::text AS "due",
           SUM(GREATEST(-"remaining", 0))::text AS "refund"
    FROM "works"
    WHERE "patientId" = ANY(${patientIds}) AND "remaining" <> 0
    GROUP BY "patientId"`
  for (const row of rows) {
    balances.set(row.patientId, { due: Number(row.due), refund: Number(row.refund) })
  }
  return balances
}

const NO_BALANCE: PatientBalance = { due: 0, refund: 0 }

/** Latest COMPLETED visit day per patient (one aggregate for the whole page). */
async function lastCompletedOf(patientIds: string[]): Promise<Map<string, Date>> {
  if (patientIds.length === 0) return new Map()
  const groups = await prisma.appointment.groupBy({
    by: ['patientId'],
    where: { patientId: { in: patientIds }, status: 'COMPLETED' },
    _max: { date: true },
  })
  return new Map(groups.flatMap((g) => (g._max.date ? [[g.patientId, g._max.date] as const] : [])))
}

/**
 * Whether another patient already has this file number, ignoring case (`a12` is `A12` on paper).
 * The unique index only catches the exact spelling; this runs in the writer's transaction.
 */
export async function fileNumberTaken(
  tx: Prisma.TransactionClient,
  fileNumber: string,
  exceptId?: string,
): Promise<boolean> {
  const count = await tx.patient.count({
    where: {
      fileNumber: { equals: fileNumber, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  })
  return count > 0
}

/**
 * A new patient's row, for a module that creates one inside its own transaction (appointments
 * creates the patient together with their first appointment).
 */
export const newPatientData = (
  patient: PatientFields,
): Prisma.PatientCreateWithoutAppointmentsInput => ({
  ...patient,
  dateOfBirth: patient.dateOfBirth ? toDbDate(patient.dateOfBirth) : null,
})

/** The rows a patient delete removed (ids and payment types only — for the activity record). */
export type DeletedPatient = {
  workIds: string[]
  payments: { id: string; workId: string; type: 'PAYMENT' | 'REFUND' }[]
  appointmentIds: string[]
}

export type PatientsRepository = {
  findPage: (query: ListPatientsQuery) => Promise<{ items: PatientListItem[]; total: number }>
  findById: (id: string) => Promise<Patient | null>
  /**
   * Corrects the patient's own fields, or (de)activates them. null when the row no longer exists.
   * A deactivation is refused (`{ upcoming }`, how many) while the patient has pending appointments
   * that haven't started at `now` (the local wall clock): an inactive patient gets nothing
   * upcoming. It takes the patient's row lock, so a booking made at the same moment (which
   * share-locks the patient) either comes first and is counted, or waits and sees them inactive.
   */
  update: (
    id: string,
    input: UpdatePatientBody,
    now: { date: string; time: string },
  ) => Promise<Patient | null | 'file-number-taken' | { upcoming: number }>
  /**
   * Deletes the patient with everything that is theirs: their works (items and teeth by cascade),
   * the works' payments, their appointments and the visit links. null when there is no such
   * patient. Returns what went, for the activity record.
   */
  delete: (id: string) => Promise<DeletedPatient | null>
  visitStats: (patientId: string) => Promise<VisitStats>
  balance: (patientId: string) => Promise<PatientBalance>
  findVisitsPage: (
    patientId: string,
    query: ListPatientVisitsQuery,
  ) => Promise<{ items: PatientVisit[]; total: number }>
}

export function createPatientsRepository(): PatientsRepository {
  return {
    async findPage(query) {
      const where = patientsWhere(query)
      const [rows, total] = await Promise.all([
        pageRows(where, query),
        prisma.patient.count({ where }),
      ])
      const ids = rows.map((row) => row.id)
      const [balances, lastVisits] = await Promise.all([balancesOf(ids), lastCompletedOf(ids)])
      const items = rows.map((row) => {
        const lastVisit = lastVisits.get(row.id)
        return {
          ...toPatient(row),
          visitsCount: row._count.appointments,
          lastVisit: lastVisit ? fromDbDate(lastVisit) : null,
          balance: balances.get(row.id) ?? NO_BALANCE,
        }
      })
      return { items, total }
    },

    async balance(patientId) {
      return (await balancesOf([patientId])).get(patientId) ?? NO_BALANCE
    },

    async findById(id) {
      const row = await prisma.patient.findUnique({ where: { id }, select })
      return row ? toPatient(row) : null
    },

    async update(id, input, now) {
      try {
        return await prisma.$transaction(async (tx) => {
          const [locked] = await tx.$queryRaw<{ isActive: boolean }[]>`
            SELECT "isActive" FROM "patients" WHERE "id" = ${id} FOR UPDATE`
          if (!locked) return null
          if (input.isActive === false && locked.isActive) {
            const upcoming = await tx.appointment.count({
              where: {
                patientId: id,
                status: 'PENDING',
                OR: [
                  { date: { gt: toDbDate(now.date) } },
                  { date: toDbDate(now.date), startTime: { gt: toDbTime(now.time) } },
                ],
              },
            })
            if (upcoming > 0) return { upcoming }
          }
          if (input.fileNumber && (await fileNumberTaken(tx, input.fileNumber, id))) {
            return 'file-number-taken' as const
          }
          const { dateOfBirth, ...fields } = input
          const row = await tx.patient.update({
            where: { id },
            data: {
              ...fields,
              ...(dateOfBirth === undefined
                ? {}
                : { dateOfBirth: dateOfBirth ? toDbDate(dateOfBirth) : null }),
            },
            select,
          })
          return toPatient(row)
        })
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.UNIQUE)) return 'file-number-taken'
        throw error
      }
    },

    // The patient's row lock queues a new appointment or work for them (they share-lock it), and
    // their works' row locks queue a payment or visit link being written, so what is read here is
    // all that goes. Payments and links are `Restrict` on the work, so they go first, explicitly.
    async delete(id) {
      return prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "patients" WHERE "id" = ${id} FOR UPDATE`
        if (locked.length === 0) return null
        const works = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "works" WHERE "patientId" = ${id} ORDER BY "id" FOR UPDATE`
        const workIds = works.map((work) => work.id)
        const [payments, appointments] = await Promise.all([
          tx.payment.findMany({
            where: { workId: { in: workIds } },
            select: { id: true, workId: true, type: true },
          }),
          tx.appointment.findMany({ where: { patientId: id }, select: { id: true } }),
        ])
        if (workIds.length > 0) {
          await tx.payment.deleteMany({ where: { workId: { in: workIds } } })
          await tx.visit.deleteMany({ where: { workId: { in: workIds } } })
          await tx.work.deleteMany({ where: { id: { in: workIds } } })
        }
        await tx.appointment.deleteMany({ where: { patientId: id } })
        await tx.patient.delete({ where: { id } })
        return { workIds, payments, appointmentIds: appointments.map((a) => a.id) }
      })
    },

    async visitStats(patientId) {
      const [groups, completed, next] = await Promise.all([
        prisma.appointment.groupBy({
          by: ['status'],
          where: { patientId },
          _count: { _all: true },
        }),
        prisma.appointment.aggregate({
          where: { patientId, status: 'COMPLETED' },
          _min: { date: true },
          _max: { date: true },
        }),
        prisma.appointment.findFirst({
          where: { patientId, status: 'PENDING' },
          select: { date: true },
          orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
        }),
      ])
      return {
        byStatus: Object.fromEntries(groups.map((g) => [g.status, g._count._all])),
        firstCompleted: completed._min.date ? fromDbDate(completed._min.date) : null,
        lastCompleted: completed._max.date ? fromDbDate(completed._max.date) : null,
        nextPending: next ? fromDbDate(next.date) : null,
      }
    },

    async findVisitsPage(patientId, query) {
      const where: Prisma.AppointmentWhereInput = {
        patientId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.doctorId ? { doctorId: query.doctorId } : {}),
      }
      const dir = query.sort === 'oldest' ? 'asc' : 'desc'
      const [rows, total] = await Promise.all([
        prisma.appointment.findMany({
          where,
          select: {
            id: true,
            date: true,
            startTime: true,
            endTime: true,
            status: true,
            notes: true,
            doctor: { select: { id: true, name: true } },
          },
          orderBy: [{ date: dir }, { startTime: dir }, { id: 'asc' }],
          ...pageArgs(query),
        }),
        prisma.appointment.count({ where }),
      ])
      const items = rows.map((row) => ({
        id: row.id,
        date: fromDbDate(row.date),
        startTime: fromDbTime(row.startTime),
        endTime: fromDbTime(row.endTime),
        status: row.status,
        notes: row.notes,
        doctor: row.doctor,
      }))
      return { items, total }
    },
  }
}
