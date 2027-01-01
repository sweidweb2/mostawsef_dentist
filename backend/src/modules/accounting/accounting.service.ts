import { conflict, notFound, validationError } from '../../errors/app-error.js'
import { ActivityActions, type ActivityLogger } from '../activity-logs/index.js'
import type {
  AccountingRepository,
  DaySum,
  DoctorDay,
  LivePayment,
  NewSettlement,
  SettlementRow,
} from './accounting.repository.js'
import type {
  CreateSettlementBody,
  PeriodQuery,
  SettingsBody,
  SettlementsQuery,
  SummaryQuery,
  VoidSettlementBody,
} from './accounting.schema.js'
import {
  type AccountingBucket,
  type AccountingPeriod,
  type AccountingSettings,
  type AccountingSummary,
  type AccountingTotals,
  centerPercentOf,
  DEFAULT_DOCTOR_PERCENT,
  fromCents,
  periodRange,
  type Settlement,
  type SettlementDetails,
  settlementShares,
  type SettlementsPeriod,
  toCents,
  toDateKey,
  toPage,
} from './accounting.types.js'

export type AccountingService = {
  summary: (query: SummaryQuery) => Promise<AccountingSummary>
  period: (query: PeriodQuery) => Promise<AccountingPeriod>
  getSettings: () => Promise<AccountingSettings>
  updateSettings: (body: SettingsBody) => Promise<AccountingSettings>
  settlements: (query: SettlementsQuery) => Promise<SettlementsPeriod>
  getSettlement: (id: string) => Promise<SettlementDetails>
  createSettlement: (body: CreateSettlementBody) => Promise<Settlement>
  voidSettlement: (id: string, body: VoidSettlementBody) => Promise<Settlement>
}

/** Stable error codes of the settlement refusals (the client shows its own text for each). */
export const SETTLEMENT_REFUSALS = {
  EXISTS: 'SETTLEMENT_EXISTS',
  NOTHING_TO_SETTLE: 'SETTLEMENT_NOTHING_TO_SETTLE',
  LAB_TOO_HIGH: 'SETTLEMENT_LAB_TOO_HIGH',
  LAB_ON_REFUND_DAY: 'SETTLEMENT_LAB_ON_REFUND_DAY',
  FUTURE_DAY: 'SETTLEMENT_FUTURE_DAY',
  ALREADY_VOIDED: 'SETTLEMENT_ALREADY_VOIDED',
} as const

/**
 * A day's payments as one comparable string: sorted `id:type:cents`. Any payment added, edited,
 * refunded or deleted after saving changes it.
 */
export function paymentsKeyOf(payments: readonly { id: string; type: string; cents: number }[]) {
  return payments
    .map((p) => `${p.id}:${p.type}:${p.cents}`)
    .sort()
    .join(',')
}

function toSettlement(row: SettlementRow, isChanged: boolean): Settlement {
  const {
    totalCents,
    labCents,
    doctorAmountCents,
    centerAmountCents,
    paymentsKey: _,
    ...rest
  } = row
  return {
    ...rest,
    total: fromCents(totalCents),
    lab: fromCents(labCents),
    remaining: fromCents(totalCents - labCents),
    doctorAmount: fromCents(doctorAmountCents),
    centerAmount: fromCents(centerAmountCents),
    isChanged: row.voidedAt === null && isChanged,
  }
}

/** Running totals in whole cents (exact), turned into dollars at the end; `count` = payments. */
type Tally = { received: number; refunded: number; count: number }

const emptyTally = (): Tally => ({ received: 0, refunded: 0, count: 0 })

function add(tally: Tally, type: DaySum['type'], amountCents: number, count = 1) {
  // Refunds lower the net but are not payments: the count is shown as "Payments: N".
  if (type === 'REFUND') {
    tally.refunded += amountCents
    return
  }
  tally.received += amountCents
  tally.count += count
}

const toTotals = (t: Tally): AccountingTotals => ({
  received: fromCents(t.received),
  refunded: fromCents(t.refunded),
  net: fromCents(t.received - t.refunded),
  count: t.count,
})

/**
 * Builds the settlement of a doctor's day from the data it was read with (refuses when the doctor
 * doesn't exist, the day's net is 0, or the lab is more than the total).
 *
 * A day whose refunds are more than what was received (a refund of money taken — and maybe
 * settled — on an earlier day) is settled too, with a negative total: the same split gives the
 * doctor a negative share, i.e. they give back their part of the refunded money. Split at the
 * percent the refunded money was settled at, it is the exact mirror of that day's share (see
 * `settlementShares`); the percent is the user's to choose, as on any day, since the API can't tell
 * which earlier day a refund undoes. Such a day has no lab.
 */
function buildSettlement(current: DoctorDay, body: CreateSettlementBody): NewSettlement {
  if (!current.doctor) throw notFound('Doctor not found')
  const tally = emptyTally()
  for (const sum of current.sums) add(tally, sum.type, sum.cents, sum.count)
  const totalCents = tally.received - tally.refunded
  if (totalCents === 0) {
    throw validationError('This doctor has no money to settle on this day', {
      field: 'day',
      code: SETTLEMENT_REFUSALS.NOTHING_TO_SETTLE,
    })
  }
  const labCents = toCents(body.lab)
  if (totalCents < 0 && labCents > 0) {
    throw validationError('A day with more refunded than received has no lab', {
      field: 'lab',
      code: SETTLEMENT_REFUSALS.LAB_ON_REFUND_DAY,
    })
  }
  if (totalCents > 0 && labCents > totalCents) {
    throw validationError('Lab cannot be more than the total', {
      field: 'lab',
      code: SETTLEMENT_REFUSALS.LAB_TOO_HIGH,
    })
  }
  const total = fromCents(totalCents)
  const shares = settlementShares(total, fromCents(labCents), body.doctorPercent)
  const rows = current.rows.map((row) => {
    const t = emptyTally()
    for (const p of row.payments) add(t, p.type, toCents(p.amount))
    return { ...row, ...toTotals(t) }
  })
  const payments = current.rows.flatMap((row) =>
    row.payments.map((p) => ({ id: p.id, type: p.type, cents: toCents(p.amount) })),
  )
  return {
    totalCents,
    labCents,
    doctorPercent: body.doctorPercent,
    centerPercent: centerPercentOf(body.doctorPercent),
    doctorAmountCents: toCents(shares.doctorAmount),
    centerAmountCents: toCents(shares.centerAmount),
    snapshot: {
      doctor: current.doctor,
      totals: { ...toTotals(tally), works: current.works },
      rows,
    },
    paymentsKey: paymentsKeyOf(payments),
  }
}

/** The live payments key of each doctor's day (`doctorId|day`). */
function liveKeys(payments: readonly LivePayment[]): Map<string, string> {
  const byDay = new Map<string, LivePayment[]>()
  for (const p of payments) {
    const key = `${p.doctorId}|${p.day}`
    byDay.set(key, [...(byDay.get(key) ?? []), p])
  }
  return new Map([...byDay].map(([key, list]) => [key, paymentsKeyOf(list)]))
}

export function createAccountingService(
  repository: AccountingRepository,
  activity?: ActivityLogger,
  /** Clock for "a day can't be settled before it comes" (the clinic's local day). */
  now: () => Date = () => new Date(),
): AccountingService {
  /** Each active row compared with its day's payments as they are now (one query). */
  async function withChanges(rows: SettlementRow[]): Promise<Settlement[]> {
    const active = rows.filter((row) => row.voidedAt === null)
    if (active.length === 0) return rows.map((row) => toSettlement(row, false))
    const days = active.map((row) => row.day).sort()
    const to = periodRange(days.at(-1)!)!.to
    const live = liveKeys(
      await repository.findLivePayments(days[0]!, to, [...new Set(active.map((r) => r.doctorId))]),
    )
    return rows.map((row) =>
      toSettlement(row, (live.get(`${row.doctorId}|${row.day}`) ?? '') !== row.paymentsKey),
    )
  }

  return {
    async summary({ year, group }) {
      const sums = await repository.sumByDay(`${year}-01-01`, `${year + 1}-01-01`)
      const total = emptyTally()
      const buckets = new Map<string, Tally>()
      for (const sum of sums) {
        // A day is `YYYY-MM-DD`; its month is the first 7 characters.
        const key = group === 'day' ? sum.day : sum.day.slice(0, 7)
        const tally = buckets.get(key) ?? emptyTally()
        add(tally, sum.type, sum.cents, sum.count)
        add(total, sum.type, sum.cents, sum.count)
        buckets.set(key, tally)
      }
      const list: AccountingBucket[] = [...buckets.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, tally]) => ({ key, ...toTotals(tally) }))
      return { year, group, totals: toTotals(total), buckets: list }
    },

    async period(query) {
      const range = periodRange(query.period)
      if (!range) throw validationError('Period must be YYYY-MM-DD or YYYY-MM', { field: 'period' })
      const { from, to } = range
      const { doctorId } = query
      // One snapshot: the totals, the page of works and the doctors agree with each other.
      const { sums, works, rows, doctors } = await repository.snapshot(async (r) => ({
        sums: await r.sumByDay(from, to, doctorId),
        works: await r.countWorks(from, to, doctorId),
        rows: await r.findWorks(from, to, query.page, query.limit, doctorId),
        doctors: await r.findDoctors(from, to),
      }))
      const total = emptyTally()
      for (const sum of sums) add(total, sum.type, sum.cents, sum.count)

      const items = rows.map((row) => {
        const tally = emptyTally()
        for (const p of row.payments) add(tally, p.type, toCents(p.amount))
        return { ...row, ...toTotals(tally) }
      })
      return {
        from,
        to,
        totals: { ...toTotals(total), works },
        rows: toPage(items, works, query),
        doctors,
      }
    },

    async getSettings() {
      return { doctorPercent: (await repository.readDoctorPercent()) ?? DEFAULT_DOCTOR_PERCENT }
    },

    async updateSettings({ doctorPercent }) {
      await repository.saveDoctorPercent(doctorPercent)
      await activity?.record({
        action: ActivityActions.ACCOUNTING_SETTINGS_UPDATE,
        entity: 'accounting',
        meta: { doctorPercent },
      })
      return { doctorPercent }
    },

    async settlements(query) {
      const range = periodRange(query.period)
      if (!range) throw validationError('Period must be YYYY-MM-DD or YYYY-MM', { field: 'period' })
      const { rows, total, sums } = await repository.findSettlements(
        range.from,
        range.to,
        query.page,
        query.limit,
        query.doctorId,
      )
      return {
        ...range,
        totals: {
          count: sums.count,
          total: fromCents(sums.totalCents),
          lab: fromCents(sums.labCents),
          doctorAmount: fromCents(sums.doctorAmountCents),
          centerAmount: fromCents(sums.centerAmountCents),
        },
        rows: toPage(await withChanges(rows), total, query),
      }
    },

    async getSettlement(id) {
      const row = await repository.findSettlement(id)
      if (!row) throw notFound('Settlement not found')
      const [settlement] = await withChanges([row])
      return { ...settlement!, snapshot: row.snapshot }
    },

    async createSettlement(body) {
      // Today may be settled (payments recorded later mark it changed); a later day can't.
      if (body.day > toDateKey(now())) {
        throw validationError('A day cannot be settled before it comes', {
          field: 'day',
          code: SETTLEMENT_REFUSALS.FUTURE_DAY,
        })
      }
      const result = await repository.createSettlement(body.day, body.doctorId, (current) =>
        buildSettlement(current, body),
      )
      if (result === 'exists') {
        throw conflict(
          'This doctor already has a settlement for this day; void it first',
          SETTLEMENT_REFUSALS.EXISTS,
        )
      }
      await activity?.record({
        action: ActivityActions.SETTLEMENT_CREATE,
        entity: 'settlement',
        entityId: result.id,
        meta: { doctorId: result.doctorId, day: result.day },
      })
      return toSettlement(result, false)
    },

    async voidSettlement(id, { reason }) {
      const result = await repository.voidSettlement(id, reason)
      if (result === 'missing') throw notFound('Settlement not found')
      if (result === 'already') {
        throw conflict('This settlement is already voided', SETTLEMENT_REFUSALS.ALREADY_VOIDED)
      }
      await activity?.record({
        action: ActivityActions.SETTLEMENT_VOID,
        entity: 'settlement',
        entityId: id,
        meta: { doctorId: result.row.doctorId, day: result.row.day },
      })
      return toSettlement(result.row, false)
    },
  }
}
