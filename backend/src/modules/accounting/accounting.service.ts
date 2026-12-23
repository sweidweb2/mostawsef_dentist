import { toPage } from '../../../../shared/src/page.js'
import { toCents } from '../../../../shared/src/works.js'
import { validationError } from '../../errors/app-error.js'
import type { AccountingRepository, DaySum } from './accounting.repository.js'
import type { PeriodQuery, SummaryQuery } from './accounting.schema.js'
import {
  type AccountingBucket,
  type AccountingPeriod,
  type AccountingSummary,
  type AccountingTotals,
  periodRange,
} from './accounting.types.js'

export type AccountingService = {
  summary: (query: SummaryQuery) => Promise<AccountingSummary>
  period: (query: PeriodQuery) => Promise<AccountingPeriod>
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
  received: t.received / 100,
  refunded: t.refunded / 100,
  net: (t.received - t.refunded) / 100,
  count: t.count,
})

export function createAccountingService(repository: AccountingRepository): AccountingService {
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
  }
}
