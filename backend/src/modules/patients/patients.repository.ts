import {
  containsText,
  fromDbDate,
  fromDbTime,
  hasPrismaCode,
  pageArgs,
  prisma,
  PrismaErrorCodes,
  toDbDate,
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
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

const ORDER_BY: Record<PatientSort, Prisma.PatientOrderByWithRelationInput[]> = {
  name: [{ fullName: 'asc' }, { id: 'asc' }],
  fileNumber: [{ fileNumber: 'asc' }],
  newest: [{ createdAt: 'desc' }, { id: 'asc' }],
  oldest: [{ createdAt: 'asc' }, { id: 'asc' }],
}

/** Every word must appear somewhere in the column (any order, case-insensitive). */
const allWords = (field: 'fullName' | 'motherName', value: string): Prisma.PatientWhereInput[] =>
  value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({ [field]: containsText(word) }))

/** Lookup fields of the patients table → Prisma `where` (all given fields AND-ed). */
export function patientsWhere(
  query: Partial<Pick<ListPatientsQuery, 'fullName' | 'motherName' | 'phone' | 'dateOfBirth'>>,
): Prisma.PatientWhereInput {
  const and: Prisma.PatientWhereInput[] = []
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
  const sumBy = (remaining: Prisma.DecimalFilter<'Work'>) =>
    prisma.work.groupBy({
      by: ['patientId'],
      where: { patientId: { in: patientIds }, remaining },
      _sum: { remaining: true },
    })
  const [due, refund] = await Promise.all([sumBy({ gt: 0 }), sumBy({ lt: 0 })])
  const entry = (id: string) => {
    const current = balances.get(id) ?? { due: 0, refund: 0 }
    balances.set(id, current)
    return current
  }
  for (const g of due) entry(g.patientId).due = g._sum.remaining?.toNumber() ?? 0
  for (const g of refund) entry(g.patientId).refund = -(g._sum.remaining?.toNumber() ?? 0)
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

export type PatientsRepository = {
  findPage: (query: ListPatientsQuery) => Promise<{ items: PatientListItem[]; total: number }>
  findById: (id: string) => Promise<Patient | null>
  /** Corrects the patient's own fields. null when the row no longer exists. */
  update: (id: string, input: UpdatePatientBody) => Promise<Patient | null | 'file-number-taken'>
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
        prisma.patient.findMany({
          where,
          select: { ...select, _count: { select: { appointments: true } } },
          orderBy: ORDER_BY[query.sort],
          ...pageArgs(query),
        }),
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

    async update(id, input) {
      try {
        return await prisma.$transaction(async (tx) => {
          if ((await tx.patient.count({ where: { id } })) === 0) return null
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
