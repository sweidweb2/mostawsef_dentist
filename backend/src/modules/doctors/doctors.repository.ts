import {
  fromDbDate,
  hasPrismaCode,
  pageArgs,
  prisma,
  PrismaErrorCodes,
  toDbDate,
  toDbTime,
} from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type {
  AppointmentCountRow,
  Doctor,
  DoctorWorkCategoryStat,
  DoctorWrite,
} from './doctors.types.js'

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

/** The local wall clock (`YYYY-MM-DD`, `HH:mm`): "upcoming" = not started yet. */
type Clock = { date: string; time: string }

/** An appointment deleted with the doctor's deactivation, and the works it was linked to. */
export type DeletedAppointment = { id: string; workIds: string[] }

const upcomingWhere = (doctorId: string, now: Clock): Prisma.AppointmentWhereInput => ({
  doctorId,
  OR: [
    { date: { gt: toDbDate(now.date) } },
    { date: toDbDate(now.date), startTime: { gt: toDbTime(now.time) } },
  ],
})

export type DoctorsRepository = {
  findPage: (page: number, limit: number) => Promise<{ items: Doctor[]; total: number }>
  create: (input: DoctorWrite) => Promise<Doctor>
  /** null when the row no longer exists. */
  update: (id: string, input: Partial<DoctorWrite>) => Promise<Doctor | null>
  /** The doctor's appointments that haven't started yet (any status); null = no such doctor. */
  countUpcoming: (id: string, now: Clock) => Promise<number | null>
  /**
   * Writes `input` with `isActive: false`. Refused (`'has-upcoming'`) while the doctor has
   * appointments that haven't started, unless `deleteUpcoming`: then those appointments and their
   * links to works are deleted in the same transaction (the works and payments stay).
   */
  deactivate: (
    id: string,
    input: Partial<DoctorWrite>,
    now: Clock,
    deleteUpcoming: boolean,
  ) => Promise<{ doctor: Doctor; deleted: DeletedAppointment[] } | null | 'has-upcoming'>
  /** `'not-found'` when missing, `'in-use'` when appointments or works still reference it. */
  delete: (id: string) => Promise<'deleted' | 'not-found' | 'in-use'>
  /** Appointment counts per doctor / day / status for `from <= date < to`. */
  countAppointments: (from: string, to: string) => Promise<AppointmentCountRow[]>
  /**
   * The doctor's work items per category done in `from <= addedOn < to` (`YYYY-MM-DD`, the day
   * each item was done — not when its work was opened), most done first; null when there is no
   * such doctor.
   */
  countWorkItems: (id: string, from: string, to: string) => Promise<DoctorWorkCategoryStat[] | null>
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
    async countUpcoming(id, now) {
      const [doctor, count] = await Promise.all([
        prisma.doctor.count({ where: { id } }),
        prisma.appointment.count({ where: upcomingWhere(id, now) }),
      ])
      return doctor > 0 ? count : null
    },
    async deactivate(id, input, now, deleteUpcoming) {
      return prisma.$transaction(async (tx) => {
        // Locks the doctor. A booking holding its share lock (`lockActiveDoctor`) is written first
        // and its appointment is found below; one that comes after waits, then sees them inactive.
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "doctors" WHERE "id" = ${id} FOR UPDATE`
        if (locked.length === 0) return null
        const upcoming = await tx.appointment.findMany({
          where: upcomingWhere(id, now),
          select: { id: true, visits: { select: { workId: true } } },
        })
        if (upcoming.length > 0 && !deleteUpcoming) return 'has-upcoming' as const
        const ids = upcoming.map((a) => a.id)
        if (ids.length > 0) {
          await tx.visit.deleteMany({ where: { appointmentId: { in: ids } } })
          await tx.appointment.deleteMany({ where: { id: { in: ids } } })
        }
        const doctor = await tx.doctor.update({
          where: { id },
          data: { ...input, isActive: false },
          select,
        })
        return {
          doctor: toDoctor(doctor),
          deleted: upcoming.map((a) => ({ id: a.id, workIds: a.visits.map((v) => v.workId) })),
        }
      })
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
    async countWorkItems(id, from, to) {
      const [doctor, groups] = await Promise.all([
        prisma.doctor.count({ where: { id } }),
        prisma.workItem.groupBy({
          by: ['workCategoryId'],
          where: {
            work: { doctorId: id },
            addedOn: { gte: toDbDate(from), lt: toDbDate(to) },
          },
          _sum: { quantity: true },
          _count: { _all: true },
        }),
      ])
      if (doctor === 0) return null
      const categories = await prisma.workCategory.findMany({
        where: { id: { in: groups.map((g) => g.workCategoryId) } },
        select: { id: true, name: true },
      })
      const names = new Map(categories.map((c) => [c.id, c.name]))
      return groups
        .map((g) => ({
          workCategoryId: g.workCategoryId,
          name: names.get(g.workCategoryId) ?? '',
          quantity: g._sum.quantity ?? 0,
          // A category appears at most once per work, so items = works.
          works: g._count._all,
        }))
        .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))
    },
  }
}
