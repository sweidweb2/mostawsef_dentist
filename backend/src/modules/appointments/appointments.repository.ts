import {
  fromDbDate,
  fromDbTime,
  hasPrismaCode,
  prisma,
  PrismaErrorCodes,
  toDbDate,
  toDbTime,
} from '../../database/index.js'
import { conflict } from '../../errors/app-error.js'
import type { NewPatientBody } from './appointments.schema.js'
import type { AppointmentStatus } from './appointments.status.js'
import type {
  Appointment,
  AppointmentWrite,
  DoctorOption,
  PatientOption,
} from './appointments.types.js'

const include = {
  patient: { select: { id: true, fullName: true, fileNumber: true } },
  doctor: { select: { id: true, name: true } },
} as const

type Row = {
  id: string
  date: Date
  startTime: Date
  endTime: Date
  status: AppointmentStatus
  notes: string | null
  patientId: string
  doctorId: string
  createdAt: Date
  updatedAt: Date
  patient: { id: string; fullName: string; fileNumber: string }
  doctor: { id: string; name: string }
}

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

function toData(input: AppointmentWrite) {
  return {
    date: toDbDate(input.date),
    startTime: toDbTime(input.startTime),
    endTime: toDbTime(input.endTime),
    patientId: input.patientId,
    doctorId: input.doctorId,
    status: input.status,
    notes: input.notes,
  }
}

export type AppointmentsRepository = {
  /** Appointments with `from <= date < to`, ordered by start. */
  findInRange: (from: string, to: string) => Promise<Appointment[]>
  findById: (id: string) => Promise<Appointment | null>
  create: (input: AppointmentWrite) => Promise<Appointment>
  /**
   * Creates the patient, then the appointment for them — one statement, so both or neither.
   * 409 when the file number is already taken.
   */
  createWithNewPatient: (
    patient: NewPatientBody,
    input: Omit<AppointmentWrite, 'patientId'>,
  ) => Promise<Appointment>
  /** null when the row no longer exists. */
  update: (id: string, input: AppointmentWrite) => Promise<Appointment | null>
  /** false when the row no longer exists. */
  delete: (id: string) => Promise<boolean>
  /** PENDING visits whose end is at or before `now` (local wall clock) → COMPLETED. */
  completePastPending: (now: { date: string; time: string }) => Promise<number>
  /** Up to `limit` patients matching name / file number / phone (all when `search` is empty). */
  searchPatients: (search: string, limit: number) => Promise<PatientOption[]>
  listDoctors: () => Promise<DoctorOption[]>
  patientExists: (id: string) => Promise<boolean>
  doctorExists: (id: string) => Promise<boolean>
}

export function createAppointmentsRepository(): AppointmentsRepository {
  return {
    async findInRange(from, to) {
      const rows = await prisma.appointment.findMany({
        where: { date: { gte: toDbDate(from), lt: toDbDate(to) } },
        include,
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      })
      return rows.map(toAppointment)
    },
    async findById(id) {
      const row = await prisma.appointment.findUnique({ where: { id }, include })
      return row ? toAppointment(row) : null
    },
    async create(input) {
      const row = await prisma.appointment.create({ data: toData(input), include })
      return toAppointment(row)
    },
    async createWithNewPatient(patient, input) {
      try {
        const row = await prisma.appointment.create({
          data: {
            date: toDbDate(input.date),
            startTime: toDbTime(input.startTime),
            endTime: toDbTime(input.endTime),
            status: input.status,
            notes: input.notes,
            doctor: { connect: { id: input.doctorId } },
            patient: {
              create: {
                ...patient,
                dateOfBirth: patient.dateOfBirth ? toDbDate(patient.dateOfBirth) : null,
              },
            },
          },
          include,
        })
        return toAppointment(row)
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.UNIQUE)) {
          throw conflict(
            'A patient with this file number already exists',
            'PATIENT_FILE_NUMBER_TAKEN',
          )
        }
        throw error
      }
    },
    async update(id, input) {
      try {
        const row = await prisma.appointment.update({ where: { id }, data: toData(input), include })
        return toAppointment(row)
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.NOT_FOUND)) return null
        throw error
      }
    },
    async delete(id) {
      const { count } = await prisma.appointment.deleteMany({ where: { id } })
      return count > 0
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
      const contains = { contains: search, mode: 'insensitive' as const }
      return prisma.patient.findMany({
        where: search
          ? { OR: [{ fullName: contains }, { fileNumber: contains }, { phone: contains }] }
          : undefined,
        select: { id: true, fullName: true, fileNumber: true, phone: true },
        orderBy: { fullName: 'asc' },
        take: limit,
      })
    },
    async listDoctors() {
      return prisma.doctor.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } })
    },
    async patientExists(id) {
      return (await prisma.patient.count({ where: { id } })) > 0
    },
    async doctorExists(id) {
      return (await prisma.doctor.count({ where: { id } })) > 0
    },
  }
}
