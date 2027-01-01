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
// A leaf file, not `works/index.js`: the works module imports this module (no cycle).
import { moveWorkDaysTx } from '../works/works.days.js'
import type {
  AppointmentCountRow,
  Doctor,
  DoctorWorkItemRow,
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
   * links to works are deleted in the same transaction (the works and payments stay; what they say
   * was done in those appointments is dated `now.date` instead of a day that won't come).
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
   * The doctor's work items with anything done in `from <= day < to` (`YYYY-MM-DD`): the item
   * itself or one of its teeth added then — with every tooth's day, for `buildWorkStats`. null
   * when there is no such doctor.
   */
  findWorkItems: (id: string, from: string, to: string) => Promise<DoctorWorkItemRow[] | null>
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
          select: { id: true, date: true },
          orderBy: { id: 'asc' },
        })
        if (upcoming.length > 0 && !deleteUpcoming) return 'has-upcoming' as const
        const ids = upcoming.map((a) => a.id)
        const workIds = new Map<string, string[]>()
        if (ids.length > 0) {
          // Locked like any appointment write, before their works, so a parallel link or edit of
          // one of them waits (and a new one can't be booked: the doctor is locked above).
          await tx.$queryRaw`
            SELECT "id" FROM "appointments" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`
          const links = await tx.visit.findMany({
            where: { appointmentId: { in: ids } },
            select: { appointmentId: true, workId: true },
          })
          for (const link of links) {
            workIds.set(link.appointmentId, [
              ...(workIds.get(link.appointmentId) ?? []),
              link.workId,
            ])
          }
          // A work planned in one of them stays (with its payments), but that day won't come: what
          // it says was done there is done today, like a work recorded outside an appointment —
          // never on a day in the future.
          for (const appointment of upcoming) {
            if (!workIds.has(appointment.id)) continue
            await moveWorkDaysTx(tx, appointment.id, fromDbDate(appointment.date), now.date, {
              ignoreAppointmentIds: ids,
            })
          }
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
          deleted: upcoming.map((a) => ({ id: a.id, workIds: workIds.get(a.id) ?? [] })),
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
    async findWorkItems(id, from, to) {
      const range = { gte: toDbDate(from), lt: toDbDate(to) }
      const [doctor, rows] = await Promise.all([
        prisma.doctor.count({ where: { id } }),
        // Bounded by what one doctor does in one period (a few hundred items at most).
        prisma.workItem.findMany({
          where: {
            work: { doctorId: id },
            OR: [{ addedOn: range }, { teeth: { some: { addedOn: range } } }],
          },
          select: {
            quantity: true,
            addedOn: true,
            workCategory: { select: { id: true, name: true } },
            teeth: { select: { addedOn: true } },
          },
        }),
      ])
      if (doctor === 0) return null
      return rows.map((row) => ({
        workCategory: row.workCategory,
        quantity: row.quantity,
        addedOn: fromDbDate(row.addedOn),
        teeth: row.teeth.map((tooth) => fromDbDate(tooth.addedOn)),
      }))
    },
  }
}
