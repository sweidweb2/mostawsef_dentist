import type { Page } from './page.js'

/**
 * Works (treatments) and their payments. Money is USD with two decimals, sent as numbers.
 * `paid` is the sum of the work's payments and `remaining = total - paid`; the API keeps both.
 */

/** Where a work's money stands: still owed, settled, or paid more than the (lowered) total. */
export const WORK_BALANCES = ['due', 'settled', 'refund'] as const
export type WorkBalance = (typeof WORK_BALANCES)[number]

export const WORK_SORTS = ['newest', 'oldest'] as const
export type WorkSort = (typeof WORK_SORTS)[number]

export type Work = {
  id: string
  total: number
  paid: number
  /** `total - paid`; negative = the clinic owes the patient a refund. */
  remaining: number
  balance: WorkBalance
  patientId: string
  doctorId: string
  workCategoryId: string
  patient: { id: string; fullName: string; fileNumber: string }
  doctor: { id: string; name: string }
  workCategory: { id: string; name: string }
  createdAt: string
  updatedAt: string
}

/** Fields written by create/update. */
export type WorkInput = {
  patientId: string
  doctorId: string
  workCategoryId: string
  total: number
}

export type WorksPage = Page<Work>

export type Payment = {
  id: string
  workId: string
  amount: number
  /** Wall-clock `YYYY-MM-DD` the money was received. */
  paidAt: string
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type PaymentInput = { amount: number; paidAt: string; notes: string | null }

export type PaymentsPage = Page<Payment>

/** A payment write answers with the work's new totals so the screen updates in one round trip. */
export type PaymentResult = { payment: Payment | null; work: Work }

/** Money in whole cents, so sums and comparisons never drift. */
export const toCents = (amount: number) => Math.round(amount * 100)
export const fromCents = (cents: number) => cents / 100

export function balanceOf(remaining: number): WorkBalance {
  const cents = toCents(remaining)
  if (cents > 0) return 'due'
  return cents < 0 ? 'refund' : 'settled'
}

/**
 * Largest amount a payment may have so the work is never paid more than its total.
 * `previousAmount` is the payment's current amount when editing it (0 for a new payment).
 * An edit may always keep or lower its amount, even while a refund is due.
 */
export function maxPaymentAmount(
  work: { total: number; paid: number },
  previousAmount = 0,
): number {
  const othersCents = toCents(work.paid) - toCents(previousAmount)
  const roomCents = toCents(work.total) - othersCents
  return fromCents(Math.max(roomCents, toCents(previousAmount), 0))
}
