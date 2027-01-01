import {
  fromDbDate,
  fromDbTime,
  hasPrismaCode,
  prisma,
  PrismaErrorCodes,
  toDbDate,
  toDbTime,
} from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { CalendarBlock, CalendarBlockWrite, WeekDay } from './calendar-blocks.types.js'

const include = {
  doctor: { select: { id: true, name: true } },
} satisfies Prisma.CalendarBlockInclude

type Row = Prisma.CalendarBlockGetPayload<{ include: typeof include }>

function toBlock(row: Row): CalendarBlock {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    doctor: row.doctor,
    date: fromDbDate(row.date),
    startTime: fromDbTime(row.startTime),
    endTime: fromDbTime(row.endTime),
    repeat: row.repeat,
    interval: row.interval,
    weekDays: [...row.weekDays].sort((a, b) => a - b) as WeekDay[],
    repeatUntil: row.repeatUntil ? fromDbDate(row.repeatUntil) : null,
    skipDates: row.skipDates.map(fromDbDate).sort(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function toData(write: CalendarBlockWrite) {
  return {
    kind: write.kind,
    title: write.title,
    doctorId: write.doctorId,
    date: toDbDate(write.date),
    startTime: toDbTime(write.startTime),
    endTime: toDbTime(write.endTime),
    repeat: write.repeat,
    interval: write.interval,
    weekDays: write.weekDays,
    repeatUntil: write.repeatUntil ? toDbDate(write.repeatUntil) : null,
    skipDates: write.skipDates.map(toDbDate),
  }
}

/** What an edit or delete does to a series, decided from the row as it is under the lock. */
export type BlockPlan = {
  /** The series' new columns. */
  update?: CalendarBlockWrite
  /** A new series (split off by "only this" / "this and following"). */
  create?: CalendarBlockWrite
  /** Delete the series. */
  delete?: boolean
}

export type BlockPlanResult = {
  current: CalendarBlock
  updated: CalendarBlock | null
  created: CalendarBlock | null
}

/** The chosen doctor was deleted meanwhile. */
export type DoctorMissing = 'doctor-missing'

export type CalendarBlocksRepository = {
  /** Series that can occur in `[from, to)` (expanded by the service). */
  /** Series that may occur in `[from, to)`; with `doctorId`, theirs and the whole clinic's. */
  findInRange: (from: string, to: string, doctorId?: string) => Promise<CalendarBlock[]>
  create: (write: CalendarBlockWrite) => Promise<CalendarBlock | DoctorMissing>
  /**
   * Locks the series, reads it and lets `plan` decide the writes from that current row — one
   * transaction, so a split (series shortened + new series) is both or neither, and two parallel
   * edits queue up. `plan` may throw (validation) to write nothing. null when the row is gone.
   */
  apply: (
    id: string,
    plan: (current: CalendarBlock) => BlockPlan,
  ) => Promise<BlockPlanResult | DoctorMissing | null>
  doctorState: (id: string) => Promise<'active' | 'inactive' | 'missing'>
}

export function createCalendarBlocksRepository(): CalendarBlocksRepository {
  return {
    async findInRange(from, to, doctorId) {
      const rows = await prisma.calendarBlock.findMany({
        where: {
          date: { lt: toDbDate(to) },
          AND: [
            // A deactivated doctor's blocks are hidden (and back if they are made active again).
            { OR: [{ doctorId: null }, { doctor: { isActive: true } }] },
            ...(doctorId ? [{ OR: [{ doctorId: null }, { doctorId }] }] : []),
          ],
          OR: [
            { repeat: 'NONE', date: { gte: toDbDate(from) } },
            { repeat: { not: 'NONE' }, repeatUntil: null },
            { repeat: { not: 'NONE' }, repeatUntil: { gte: toDbDate(from) } },
          ],
        },
        include,
        orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toBlock)
    },

    async create(write) {
      try {
        return toBlock(await prisma.calendarBlock.create({ data: toData(write), include }))
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.FOREIGN_KEY)) return 'doctor-missing'
        throw error
      }
    },

    async apply(id, plan) {
      try {
        return await prisma.$transaction(async (tx) => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "calendar_blocks" WHERE "id" = ${id} FOR UPDATE`
          if (locked.length === 0) return null
          const current = toBlock(
            await tx.calendarBlock.findUniqueOrThrow({ where: { id }, include }),
          )
          const steps = plan(current)
          let updated: CalendarBlock | null = null
          let created: CalendarBlock | null = null
          if (steps.delete) {
            await tx.calendarBlock.delete({ where: { id } })
          } else if (steps.update) {
            updated = toBlock(
              await tx.calendarBlock.update({ where: { id }, data: toData(steps.update), include }),
            )
          }
          if (steps.create) {
            created = toBlock(
              await tx.calendarBlock.create({ data: toData(steps.create), include }),
            )
          }
          return { current, updated, created }
        })
      } catch (error) {
        if (hasPrismaCode(error, PrismaErrorCodes.FOREIGN_KEY)) return 'doctor-missing'
        throw error
      }
    },

    async doctorState(id) {
      const doctor = await prisma.doctor.findUnique({ where: { id }, select: { isActive: true } })
      if (!doctor) return 'missing'
      return doctor.isActive ? 'active' : 'inactive'
    },
  }
}
