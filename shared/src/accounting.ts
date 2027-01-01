import type { DoctorOption } from './appointments.js'
import { dayKey } from './dates.js'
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
  const iso = (d: Date) => dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
  return { from: iso(start), to: iso(end) }
}

// =============================================================================
// Doctor settlements — one doctor's day closed out: total − lab, split doctor / center.
// =============================================================================

/** Clinic-wide split of what is left after the lab; the center gets `100 - doctorPercent`. */
export type AccountingSettings = { doctorPercent: number }

export const DEFAULT_DOCTOR_PERCENT = 45

/** `100 - doctorPercent`, kept to two decimals (45.5 → 54.5). */
export const centerPercentOf = (doctorPercent: number) =>
  Math.round((100 - doctorPercent) * 100) / 100

/** Rounds half away from zero, so `-x` rounds to exactly `-(x rounded)`; never answers `-0`. */
const roundSymmetric = (value: number) => (value < 0 ? -Math.round(-value) : Math.round(value)) || 0

/**
 * The split of a day: `remaining = total - lab`, the doctor gets `doctorPercent` of it rounded to
 * the cent, the center the rest — so doctor + center is always exactly `remaining`. A negative day
 * (more refunded than received) splits as the exact mirror of the same positive amount, so a refund
 * day at the same percent takes back precisely what the day it undoes gave.
 */
export function settlementShares(total: number, lab: number, doctorPercent: number) {
  const remaining = Math.round(total * 100) - Math.round(lab * 100)
  // Percent in hundredths (45.5 → 4550) so the product stays an exact integer.
  const doctor = roundSymmetric((remaining * Math.round(doctorPercent * 100)) / 10_000)
  return {
    remaining: remaining / 100,
    doctorAmount: doctor / 100,
    centerAmount: (remaining - doctor || 0) / 100,
  }
}

/** What a settlement was built from, frozen when it was saved (never updated afterwards). */
export type SettlementSnapshot = {
  doctor: DoctorOption
  totals: AccountingTotals & { works: number }
  /** Every work of the doctor paid that day, with that day's payments, as they were. */
  rows: AccountingWorkRow[]
}

export type Settlement = {
  id: string
  /** `YYYY-MM-DD`. */
  day: string
  doctorId: string
  /** The doctor's name when the settlement was saved. */
  doctorName: string
  /**
   * The doctor's net that day (received − refunded). Negative on a day whose refunds were more
   * than what was received: the shares are negative too (the doctor gives back their part), and
   * the lab is 0.
   */
  total: number
  lab: number
  remaining: number
  doctorPercent: number
  centerPercent: number
  doctorAmount: number
  centerAmount: number
  createdAt: string
  voidedAt: string | null
  voidReason: string | null
  /**
   * Active only: the day's payments of this doctor no longer match the snapshot (one was added,
   * changed, refunded or deleted after saving). Always false for a voided settlement.
   */
  isChanged: boolean
}

export type SettlementDetails = Settlement & { snapshot: SettlementSnapshot }

/** Sums of the active (not voided) settlements of a list. */
export type SettlementTotals = {
  count: number
  total: number
  lab: number
  doctorAmount: number
  centerAmount: number
}

/** The settlements of a day or month (one doctor's if filtered), newest day first. */
export type SettlementsPeriod = {
  from: string
  to: string
  totals: SettlementTotals
  rows: Page<Settlement>
}

/**
 * Create body. The total is never sent: the API reads it from the day's payments. The day is today
 * at latest; `lab` must be 0 when the day's net is negative.
 */
export type SettlementInput = {
  day: string
  doctorId: string
  lab: number
  doctorPercent: number
}

export type SettlementVoidInput = { reason: string }
