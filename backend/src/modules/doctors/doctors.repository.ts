import {
  fromDbDate,
  hasPrismaCode,
  pageArgs,
  prisma,
  PrismaErrorCodes,
  toDbDate,
} from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { AppointmentCountRow, Doctor, DoctorWrite } from './doctors.types.js'

const select = {
  id: true,
  name: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DoctorSelect

type Row = Prisma.DoctorGetPayload<{ select: typeof select }>

const toDoctor = (row: Row): Doctor => ({
  id: row.id,
  name: row.name,
  phone: row.phone,
  isActive: row.isActive,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

export type DoctorsRepository = {
  findPage: (page: number, limit: number) => Promise<{ items: Doctor[]; total: number }>
  create: (input: DoctorWrite) => Promise<Doctor>
  /** null when the row no longer exists. */
  update: (id: string, input: Partial<DoctorWrite>) => Promise<Doctor | null>
  /** `'not-found'` when missing, `'in-use'` when appointments or works still reference it. */
  delete: (id: string) => Promise<'deleted' | 'not-found' | 'in-use'>
  /** Appointment counts per doctor / day / status for `from <= date < to`. */
  countAppointments: (from: string, to: string) => Promise<AppointmentCountRow[]>
}

export function createDoctorsRepository(): DoctorsRepository {
  return {
    async findPage(page, limit) {
      const [rows, total] = await Promise.all([
        prisma.doctor.findMany({
          select,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          ...pageArgs({ page, limit }),
        }),
        prisma.doctor.count(),
      ])
      return { items: rows.map(toDoctor), total }
    },
    async create(input) {
      return toDoctor(await prisma.doctor.create({ data: input, select }))
    },
    async update(id, input) {
      try {
        return toDoctor(await prisma.doctor.update({ where: { id }, data: input, select }))
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.NOT_FOUND)) return null
        throw error
      }
    },
    async delete(id) {
      const [appointments, works] = await Promise.all([
        prisma.appointment.count({ where: { doctorId: id } }),
        prisma.work.count({ where: { doctorId: id } }),
      ])
      if (appointments + works > 0) return 'in-use'
      try {
        const { count } = await prisma.doctor.deleteMany({ where: { id } })
        return count > 0 ? 'deleted' : 'not-found'
      } catch (error) {
        // A row referencing the doctor was added between the check and the delete.
        if (hasPrismaCode(error, PrismaErrorCodes.FOREIGN_KEY)) return 'in-use'
        throw error
      }
    },
    async countAppointments(from, to) {
      const groups = await prisma.appointment.groupBy({
        by: ['doctorId', 'date', 'status'],
        where: { date: { gte: toDbDate(from), lt: toDbDate(to) } },
        _count: { _all: true },
      })
      return groups.map((g) => ({
        doctorId: g.doctorId,
        date: fromDbDate(g.date),
        status: g.status,
        count: g._count._all,
      }))
    },
  }
}
