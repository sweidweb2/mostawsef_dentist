import {
  fromDbDate,
  hasPrismaCode,
  pageArgs,
  prisma,
  PrismaErrorCodes,
  toDbDate,
} from '../../database/index.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { toPayment, toWork, workInclude } from '../works/index.js'
import {
  type AccountingWorkRow,
  type DoctorOption,
  type PaymentType,
  type Settlement,
  type SettlementDetails,
  type SettlementSnapshot,
  toCents,
} from './accounting.types.js'

/** Sum of one payment type on one day, in whole cents. */
export type DaySum = { day: string; type: PaymentType; cents: number; count: number }

/** One work and its payments in the period (amounts in whole cents, for exact sums). */
export type WorkMoney = Omit<AccountingWorkRow, 'received' | 'refunded' | 'net' | 'count'>

export type AccountingReads = {
  /** Payments with `from <= paidAt < to` (of one doctor's works if given), per day and type. */
  sumByDay: (from: string, to: string, doctorId?: string) => Promise<DaySum[]>
  /** How many works (of one doctor if given) had a payment in the period. */
  countWorks: (from: string, to: string, doctorId?: string) => Promise<number>
  /** Works with a payment in the period (newest work first), each with only those payments. */
  findWorks: (
    from: string,
    to: string,
    page: number,
    limit: number,
    doctorId?: string,
  ) => Promise<WorkMoney[]>
  /** Doctors who had a work with a payment in the period, by name. */
  findDoctors: (from: string, to: string) => Promise<DoctorOption[]>
}

/** A settlement as stored, without its snapshot; money in whole cents. */
export type SettlementRow = Omit<
  Settlement,
  'total' | 'lab' | 'remaining' | 'doctorAmount' | 'centerAmount' | 'isChanged'
> & {
  totalCents: number
  labCents: number
  doctorAmountCents: number
  centerAmountCents: number
  paymentsKey: string
}

/** What the service decided to save for a day (money in whole cents). */
export type NewSettlement = {
  totalCents: number
  labCents: number
  doctorPercent: number
  centerPercent: number
  doctorAmountCents: number
  centerAmountCents: number
  snapshot: SettlementSnapshot
  paymentsKey: string
}

/** One doctor's day as it is now: their name (null = no such doctor), sums and works. */
export type DoctorDay = {
  doctor: DoctorOption | null
  sums: DaySum[]
  works: number
  rows: WorkMoney[]
}

/** A live payment of a doctor's day, to compare with a settlement's snapshot. */
export type LivePayment = {
  doctorId: string
  day: string
  id: string
  type: PaymentType
  cents: number
}

export type SettlementSums = {
  count: number
  totalCents: number
  labCents: number
  doctorAmountCents: number
  centerAmountCents: number
}

export type AccountingRepository = AccountingReads & {
  /**
   * Runs `read` on one read-only snapshot, so a report's totals, rows and doctors agree even when
   * a payment is saved while it is being built. The reads run one after another (one connection).
   */
  snapshot: <T>(read: (reads: AccountingReads) => Promise<T>) => Promise<T>

  /** The clinic's doctor share (percent), or null when never set. */
  readDoctorPercent: () => Promise<number | null>
  saveDoctorPercent: (doctorPercent: number) => Promise<void>

  /**
   * Reads the doctor's day and saves what `decide` builds from it, in one transaction — the
   * snapshot is exactly the data the total came from. `decide` may throw to refuse. 'exists' when
   * the doctor already has an active settlement that day.
   */
  createSettlement: (
    day: string,
    doctorId: string,
    decide: (current: DoctorDay) => NewSettlement,
  ) => Promise<SettlementRow | 'exists'>
  /** Settlements with `from <= day < to` (one doctor's if given): newest day first, a page. */
  findSettlements: (
    from: string,
    to: string,
    page: number,
    limit: number,
    doctorId?: string,
  ) => Promise<{ rows: SettlementRow[]; total: number; sums: SettlementSums }>
  findSettlement: (
    id: string,
  ) => Promise<(SettlementRow & { snapshot: SettlementDetails['snapshot'] }) | null>
  /** Payments of these doctors with `from <= paidAt < to`, as they are now. */
  findLivePayments: (from: string, to: string, doctorIds: string[]) => Promise<LivePayment[]>
  /** Voids an active settlement: 'voided', 'already' (voided before) or 'missing'. */
  voidSettlement: (
    id: string,
    reason: string,
  ) => Promise<{ status: 'voided'; row: SettlementRow } | 'already' | 'missing'>
}

type Db = Prisma.TransactionClient

/** Allowed time for a report snapshot (it only reads one period). */
const SNAPSHOT_TIMEOUT_MS = 15_000

const cents = (value: { toNumber: () => number }) => toCents(value.toNumber())

const inRange = (from: string, to: string) => ({ gte: toDbDate(from), lt: toDbDate(to) })

/** The report reads on `db`: the client, or a snapshot transaction. */
function readsOn(db: Db): AccountingReads {
  return {
    async sumByDay(from, to, doctorId) {
      const rows = await db.payment.groupBy({
        by: ['paidAt', 'type'],
        where: { paidAt: inRange(from, to), ...(doctorId ? { work: { doctorId } } : {}) },
        _sum: { amount: true },
        _count: { _all: true },
      })
      return rows.map((row) => ({
        day: fromDbDate(row.paidAt),
        type: row.type,
        cents: row._sum.amount ? cents(row._sum.amount) : 0,
        count: row._count._all,
      }))
    },

    countWorks(from, to, doctorId) {
      return db.work.count({
        where: { doctorId, payments: { some: { paidAt: inRange(from, to) } } },
      })
    },

    findDoctors(from, to) {
      return db.doctor.findMany({
        where: { works: { some: { payments: { some: { paidAt: inRange(from, to) } } } } },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      })
    },

    async findWorks(from, to, page, limit, doctorId) {
      const paidAt = inRange(from, to)
      const include = {
        ...workInclude,
        payments: {
          where: { paidAt },
          orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        },
      } satisfies Prisma.WorkInclude
      const rows = await db.work.findMany({
        where: { doctorId, payments: { some: { paidAt } } },
        include,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs({ page, limit }),
      })
      return rows.map((row) => ({
        work: toWork(row),
        payments: row.payments.map(toPayment),
      }))
    },
  }
}

const SETTINGS_KEY = 'accounting'

/** Settlement columns of a list (never the snapshot) + the doctor's name. */
const settlementSelect = {
  id: true,
  day: true,
  doctorId: true,
  total: true,
  lab: true,
  doctorPercent: true,
  centerPercent: true,
  doctorAmount: true,
  centerAmount: true,
  paymentsKey: true,
  createdAt: true,
  voidedAt: true,
  voidReason: true,
  doctor: { select: { name: true } },
} satisfies Prisma.DoctorSettlementSelect

type SettlementRecord = Prisma.DoctorSettlementGetPayload<{ select: typeof settlementSelect }>

function toSettlementRow(row: SettlementRecord): SettlementRow {
  return {
    id: row.id,
    day: fromDbDate(row.day),
    doctorId: row.doctorId,
    doctorName: row.doctor.name,
    totalCents: cents(row.total),
    labCents: cents(row.lab),
    doctorPercent: row.doctorPercent.toNumber(),
    centerPercent: row.centerPercent.toNumber(),
    doctorAmountCents: cents(row.doctorAmount),
    centerAmountCents: cents(row.centerAmount),
    paymentsKey: row.paymentsKey,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
  }
}

/** Money as an exact 2-decimal string for a `Decimal(12, 2)` column. */
const money = (value: number) => (value / 100).toFixed(2)

/** A day's works are few; this only bounds a pathological day. */
const MAX_DAY_WORKS = 5_000

/** Allowed time for reading a day and saving its settlement. */
const SETTLE_TIMEOUT_MS = 15_000

export function createAccountingRepository(): AccountingRepository {
  return {
    ...readsOn(prisma),

    async readDoctorPercent() {
      const row = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } })
      const value = (row?.value as { doctorPercent?: unknown } | null)?.doctorPercent
      return typeof value === 'number' ? value : null
    },

    async saveDoctorPercent(doctorPercent) {
      const value = { doctorPercent }
      await prisma.appSetting.upsert({
        where: { key: SETTINGS_KEY },
        create: { key: SETTINGS_KEY, value },
        update: { value },
      })
    },

    async createSettlement(day, doctorId, decide) {
      const next = new Date(toDbDate(day))
      next.setUTCDate(next.getUTCDate() + 1)
      const to = fromDbDate(next)
      try {
        return await prisma.$transaction(
          async (tx) => {
            const active = await tx.doctorSettlement.findFirst({
              where: { doctorId, day: toDbDate(day), voidedAt: null },
              select: { id: true },
            })
            if (active) return 'exists' as const
            const reads = readsOn(tx)
            const doctor = await tx.doctor.findUnique({
              where: { id: doctorId },
              select: { id: true, name: true },
            })
            const current: DoctorDay = {
              doctor,
              sums: await reads.sumByDay(day, to, doctorId),
              works: await reads.countWorks(day, to, doctorId),
              rows: doctor ? await reads.findWorks(day, to, 1, MAX_DAY_WORKS, doctorId) : [],
            }
            const data = decide(current)
            const row = await tx.doctorSettlement.create({
              data: {
                doctorId,
                day: toDbDate(day),
                total: money(data.totalCents),
                lab: money(data.labCents),
                doctorPercent: data.doctorPercent.toFixed(2),
                centerPercent: data.centerPercent.toFixed(2),
                doctorAmount: money(data.doctorAmountCents),
                centerAmount: money(data.centerAmountCents),
                snapshot: data.snapshot as unknown as Prisma.InputJsonValue,
                paymentsKey: data.paymentsKey,
              },
              select: settlementSelect,
            })
            return toSettlementRow(row)
          },
          { isolationLevel: 'RepeatableRead', timeout: SETTLE_TIMEOUT_MS },
        )
      } catch (error) {
        // Saved by someone else at the same moment: the one-active-per-day index refused it.
        if (hasPrismaCode(error, PrismaErrorCodes.UNIQUE)) return 'exists'
        throw error
      }
    },

    async findSettlements(from, to, page, limit, doctorId) {
      const where = { day: inRange(from, to), doctorId } satisfies Prisma.DoctorSettlementWhereInput
      const [rows, total, sums] = await prisma.$transaction([
        prisma.doctorSettlement.findMany({
          where,
          select: settlementSelect,
          // Newest day first; on one day, active before voided, then newest saved first.
          orderBy: [
            { day: 'desc' },
            { voidedAt: { sort: 'desc', nulls: 'first' } },
            { createdAt: 'desc' },
            { id: 'asc' },
          ],
          ...pageArgs({ page, limit }),
        }),
        prisma.doctorSettlement.count({ where }),
        prisma.doctorSettlement.aggregate({
          where: { ...where, voidedAt: null },
          _count: { _all: true },
          _sum: { total: true, lab: true, doctorAmount: true, centerAmount: true },
        }),
      ])
      const sum = (v: { toNumber: () => number } | null) => (v ? cents(v) : 0)
      return {
        rows: rows.map(toSettlementRow),
        total,
        sums: {
          count: sums._count._all,
          totalCents: sum(sums._sum.total),
          labCents: sum(sums._sum.lab),
          doctorAmountCents: sum(sums._sum.doctorAmount),
          centerAmountCents: sum(sums._sum.centerAmount),
        },
      }
    },

    async findSettlement(id) {
      const row = await prisma.doctorSettlement.findUnique({
        where: { id },
        select: { ...settlementSelect, snapshot: true },
      })
      if (!row) return null
      return {
        ...toSettlementRow(row),
        snapshot: row.snapshot as unknown as SettlementDetails['snapshot'],
      }
    },

    async findLivePayments(from, to, doctorIds) {
      if (doctorIds.length === 0) return []
      const rows = await prisma.payment.findMany({
        where: { paidAt: inRange(from, to), work: { doctorId: { in: doctorIds } } },
        select: {
          id: true,
          type: true,
          amount: true,
          paidAt: true,
          work: { select: { doctorId: true } },
        },
      })
      return rows.map((row) => ({
        doctorId: row.work.doctorId,
        day: fromDbDate(row.paidAt),
        id: row.id,
        type: row.type,
        cents: cents(row.amount),
      }))
    },

    async voidSettlement(id, reason) {
      const { count } = await prisma.doctorSettlement.updateMany({
        where: { id, voidedAt: null },
        data: { voidedAt: new Date(), voidReason: reason },
      })
      const row = await prisma.doctorSettlement.findUnique({
        where: { id },
        select: settlementSelect,
      })
      if (!row) return 'missing'
      return count === 0 ? 'already' : { status: 'voided', row: toSettlementRow(row) }
    },

    snapshot(read) {
      return prisma.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY')
          return read(readsOn(tx))
        },
        { isolationLevel: 'RepeatableRead', timeout: SNAPSHOT_TIMEOUT_MS },
      )
    },
  }
}
