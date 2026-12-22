import { prisma } from '../../database/prisma.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { AppointmentStatus } from '../appointments/appointments.status.js'
import type { ListPatientsQuery, ListPatientVisitsQuery, PatientSort } from './patients.schema.js'
import type { BloodType, Patient, PatientListItem, PatientVisit } from './patients.types.js'

/** `DATE` / `TIME` columns hold the clinic's wall clock — converted as UTC (see appointments). */
const toDbDate = (date: string) => new Date(`${date}T00:00:00.000Z`)
const fromDbDate = (value: Date) => value.toISOString().slice(0, 10)
const fromDbTime = (value: Date) => value.toISOString().slice(11, 16)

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
} as const

type Row = {
  id: string
  fullName: string
  fileNumber: string
  phone: string | null
  motherName: string | null
  dateOfBirth: Date | null
  bloodType: BloodType | null
  createdAt: Date
  updatedAt: Date
}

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

const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const })

/** Every word must appear somewhere in the column (any order, case-insensitive). */
const allWords = (field: 'fullName' | 'motherName', value: string): Prisma.PatientWhereInput[] =>
  value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({ [field]: contains(word) }))

/** Lookup fields of the patients table → Prisma `where` (all given fields AND-ed). */
export function patientsWhere(
  query: Partial<Pick<ListPatientsQuery, 'fullName' | 'motherName' | 'phone' | 'dateOfBirth'>>,
): Prisma.PatientWhereInput {
  const and: Prisma.PatientWhereInput[] = []
  if (query.fullName) and.push(...allWords('fullName', query.fullName))
  if (query.motherName) and.push(...allWords('motherName', query.motherName))
  if (query.phone) and.push({ phone: contains(query.phone) })
  if (query.dateOfBirth) and.push({ dateOfBirth: toDbDate(query.dateOfBirth) })
  return and.length > 0 ? { AND: and } : {}
}

export type VisitStats = {
  byStatus: Partial<Record<AppointmentStatus, number>>
  firstCompleted: string | null
  lastCompleted: string | null
  nextPending: string | null
}

export type PatientsRepository = {
  findPage: (query: ListPatientsQuery) => Promise<{ items: PatientListItem[]; total: number }>
  findById: (id: string) => Promise<Patient | null>
  visitStats: (patientId: string) => Promise<VisitStats>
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
          select: {
            ...select,
            _count: { select: { appointments: true } },
            appointments: {
              where: { status: 'COMPLETED' },
              select: { date: true },
              orderBy: [{ date: 'desc' }],
              take: 1,
            },
          },
          orderBy: ORDER_BY[query.sort],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        prisma.patient.count({ where }),
      ])
      const items = rows.map((row) => ({
        ...toPatient(row),
        visitsCount: row._count.appointments,
        lastVisit: row.appointments[0] ? fromDbDate(row.appointments[0].date) : null,
      }))
      return { items, total }
    },

    async findById(id) {
      const row = await prisma.patient.findUnique({ where: { id }, select })
      return row ? toPatient(row) : null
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
          skip: (query.page - 1) * query.limit,
          take: query.limit,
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
