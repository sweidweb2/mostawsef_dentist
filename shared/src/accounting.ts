import type { DoctorOption } from './appointments.js'
import type { Page } from './page.js'
import type { Payment, Work } from './works.js'

/**
 * Accounting: the money that changed hands, by payment date. A PAYMENT is money received, a
 * REFUND money given back; `net = received - refunded`. Days are wall-clock `YYYY-MM-DD`,
 * months `YYYY-MM`. Money is USD with two decimals, sent as numbers.
 */

export const ACCOUNTING_GROUPS = ['day', 'month'] as const
export type AccountingGroup = (typeof ACCOUNTING_GROUPS)[number]

export type AccountingTotals = {
  received: number
  refunded: number
  /** `received - refunded`. */
  net: number
  /** Payments received (refunds are not counted). */
  count: number
}

/** One day (`YYYY-MM-DD`) or month (`YYYY-MM`) of a year. */
export type AccountingBucket = AccountingTotals & { key: string }

/** A year's money per day or per month; days/months without payments are left out. */
export type AccountingSummary = {
  year: number
  group: AccountingGroup
  totals: AccountingTotals
  buckets: AccountingBucket[]
}

/** One work that had money in the period: its payments and refunds in that period only. */
export type AccountingWorkRow = AccountingTotals & {
  work: Work
  payments: Payment[]
}

/**
 * A day or month in detail: its totals, and its works (paged, newest work first). With a
 * `doctorId` filter, totals and works are that doctor's only.
 */
export type AccountingPeriod = {
  /** First day, `YYYY-MM-DD`. */
  from: string
  /** Day after the last, `YYYY-MM-DD` (exclusive). */
  to: string
  totals: AccountingTotals & { works: number }
  rows: Page<AccountingWorkRow>
  /** Doctors with money in the period (ignores the doctor filter), by name — the filter's choices. */
  doctors: DoctorOption[]
}

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * The `[from, to)` day range of a period: `YYYY-MM-DD` is that day, `YYYY-MM` that month.
 * null when the key is neither (or not a real date).
 */
export function periodRange(key: string): { from: string; to: string } | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  const month = /^(\d{4})-(\d{2})$/.exec(key)
  if (!day && !month) return null
  const [year, mon, date] = (day ?? month)!.slice(1).map(Number) as [number, number, number?]
  const start = new Date(Date.UTC(year, mon - 1, date ?? 1))
  if (start.getUTCMonth() !== mon - 1 || (date !== undefined && start.getUTCDate() !== date)) {
    return null
  }
  const end = new Date(start)
  if (day) end.setUTCDate(end.getUTCDate() + 1)
  else end.setUTCMonth(end.getUTCMonth() + 1)
  const iso = (d: Date) =>
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  return { from: iso(start), to: iso(end) }
}
