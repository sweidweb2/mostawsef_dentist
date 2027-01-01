import type { AppointmentStatus } from './appointment-status.js'
import type { Page } from './page.js'
import type { ChartType, ToothHistoryEntry, ToothTreatments } from './teeth.js'

/**
 * Works (treatments) and their payments. Money is USD with two decimals, sent as numbers.
 * A work has one or more items (a category × quantity at the work's own unit price);
 * `total` is the sum of its items, `paid` the sum of its payments and `remaining = total - paid`.
 * The API keeps all three.
 */

/** Where a work's money stands: still owed, settled, or paid more than the (lowered) total. */
export const WORK_BALANCES = ['due', 'settled', 'refund'] as const
export type WorkBalance = (typeof WORK_BALANCES)[number]

export const WORK_SORTS = ['newest', 'oldest'] as const
export type WorkSort = (typeof WORK_SORTS)[number]

/** One category on a work: its own unit price (copied from the price list, then kept). */
export type WorkItem = {
  id: string
  workCategoryId: string
  workCategory: { id: string; name: string }
  price: number
  quantity: number
  /** `price × quantity`. */
  amount: number
  /** The chart the teeth were picked on; null when the item has no teeth. */
  chartType: ChartType | null
  /** FDI codes (`'16'`, `'55'`), sorted; empty when none. */
  teeth: string[]
  /**
   * Wall-clock `YYYY-MM-DD` the item was done: the appointment's date when added from one, else
   * the day it was recorded. Kept while the item stays on the work.
   */
  addedOn: string
}

export type Work = {
  id: string
  /** Sum of the items' amounts. */
  total: number
  paid: number
  /** `total - paid`; negative = the clinic owes the patient a refund. */
  remaining: number
  balance: WorkBalance
  /**
   * Payment and refund rows recorded (not money). Any at all keep the work with its patient and
   * doctor — even when refunds brought `paid` back to 0. Deleting the work deletes them too.
   */
  paymentCount: number
  /** Appointments the work is linked to (all of them lose it when it is deleted). */
  appointmentCount: number
  patientId: string
  doctorId: string
  patient: { id: string; fullName: string; fileNumber: string | null }
  doctor: { id: string; name: string }
  /** At least one; each category at most once. In the order they were added. */
  items: WorkItem[]
  createdAt: string
  updatedAt: string
}

/** One item as written: the total is computed from these, never sent. */
export type WorkItemInput = {
  workCategoryId: string
  price: number
  quantity: number
  /** Needed with teeth; ignored without (stored as null). */
  chartType?: ChartType | null
  /**
   * The item's teeth. Absent keeps what an edited item already has (matched by its category);
   * `[]` clears them.
   */
  teeth?: string[]
}

/** Fields written by create/update. An update with `items` replaces the whole list. */
export type WorkInput = {
  patientId: string
  doctorId: string
  items: WorkItemInput[]
}

/**
 * `PATCH /works/:id` body. `appointmentId`: the edit is made from that appointment (the work must
 * be linked to it) — new items and teeth are done on the appointment's day instead of today.
 */
export type WorkUpdate = Partial<WorkInput> & { appointmentId?: string }

/** Most categories on one work, and most of one category. */
export const MAX_WORK_ITEMS = 20
export const MAX_ITEM_QUANTITY = 100

/** `price × quantity` of every item, summed in whole cents (no float drift). */
export function itemsTotal(items: readonly { price: number; quantity: number }[]): number {
  return fromCents(items.reduce((sum, item) => sum + toCents(item.price) * item.quantity, 0))
}

export type WorksPage = Page<Work>

/** One tooth's treatments for a patient, newest first (by the day the tooth was done). */
export type ToothHistoryPage = Page<ToothHistoryEntry>

/** The patient's teeth that have any treatment recorded, sorted. */
export type PatientTeeth = {
  patientId: string
  teeth: string[]
  /** Per treated tooth: its latest treatments (the chart's tooltip) and how many in all. */
  treatments: Record<string, ToothTreatments>
}

/** PAYMENT = money received from the patient; REFUND = money given back to them. */
export const PAYMENT_TYPES = ['PAYMENT', 'REFUND'] as const
export type PaymentType = (typeof PAYMENT_TYPES)[number]

export type Payment = {
  id: string
  workId: string
  type: PaymentType
  /** Always positive; a REFUND counts against the work's `paid`. */
  amount: number
  /** Wall-clock `YYYY-MM-DD` the money changed hands. */
  paidAt: string
  notes: string | null
  createdAt: string
  updatedAt: string
}

/** Create body. The type is fixed once recorded (delete and re-record to change it). */
export type PaymentInput = {
  type: PaymentType
  amount: number
  paidAt: string
  notes: string | null
}

/** Update body: any of the fields except the type. */
export type PaymentUpdate = Partial<Omit<PaymentInput, 'type'>>

export type PaymentsPage = Page<Payment>

/**
 * `DELETE /works/:id` query: the payments the confirmation showed. The delete is refused when the
 * work's payments changed since (`WORK_PAYMENTS_CHANGED`), so nobody deletes money unseen.
 */
export type DeleteWorkQuery = {
  /** `paymentCount` as shown. */
  payments: number
  /** Net paid (`paid`) in whole cents as shown. */
  cents: number
}

/** What deleting a work removed with it. */
export type DeletedWork = {
  workId: string
  /** Payment and refund rows deleted with the work. */
  paymentCount: number
  /** The appointments it was linked to. */
  appointmentIds: string[]
}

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

/**
 * Largest amount a refund may have: never more than what was paid above the total, so a refund
 * can't push the work back into "still to pay". `previousAmount` is the refund's current amount
 * when editing it (0 for a new refund); lowering one is always allowed.
 */
export function maxRefundAmount(work: { total: number; paid: number }, previousAmount = 0): number {
  const overpaidCents = toCents(work.paid) - toCents(work.total)
  return fromCents(toCents(previousAmount) + Math.max(overpaidCents, 0))
}

/** One payment/refund write as the money rule sees it (`paid` = net paid before the write). */
export type PaymentChange = {
  total: number
  paid: number
  type: PaymentType
  /** Current amount of the row being edited/deleted; 0 for a new one. */
  previousAmount: number
  /** Amount after the write; 0 for a delete. */
  nextAmount: number
  /** Sum of the work's refunds before the write (money already given back). */
  refunded: number
}

/**
 * Why a payment/refund write is refused, or null when it is allowed:
 * - `exceeds-remaining`: a payment would make the work paid more than its total;
 * - `exceeds-refund-due`: a refund would give back more than was overpaid;
 * - `below-refunded`: lowering/deleting a payment would take away money a refund already gave
 *   back — while the work has refunds, what stays paid must still cover its total (else the
 *   patient would owe money while having been refunded). Lower or delete the refunds first;
 * - `refund-before-payment`: a refund would be dated before the work's first payment (money can't
 *   be given back before it was received), checked by the API on the work's dates.
 * Lowering or deleting a refund is always allowed (it can't exceed what was paid).
 */
export type PaymentRefusal =
  'exceeds-remaining' | 'exceeds-refund-due' | 'below-refunded' | 'refund-before-payment'

export function paymentChangeRefusal(change: PaymentChange): PaymentRefusal | null {
  const delta = toCents(change.nextAmount) - toCents(change.previousAmount)
  const paid = toCents(change.paid)
  const total = toCents(change.total)
  if (change.type === 'PAYMENT') {
    if (delta > 0 && paid + delta > total) return 'exceeds-remaining'
    if (delta >= 0) return null
    const after = paid + delta
    if (after < 0 || (toCents(change.refunded) > 0 && after < total)) return 'below-refunded'
    return null
  }
  return delta > 0 && paid - delta < total ? 'exceeds-refund-due' : null
}

/**
 * Whether an edit of the items would raise the work's total above what stays paid while it has
 * refunds — the same rule as `below-refunded`, seen from the items: money given back means the
 * patient was paid up, so the work can't then ask them for more. A total that doesn't go up (or
 * stays covered) is always fine. Lower or delete the refunds first, or record a separate work.
 */
export function totalAboveRefunded(work: {
  total: number
  nextTotal: number
  paid: number
  refunded: number
}): boolean {
  const next = toCents(work.nextTotal)
  return toCents(work.refunded) > 0 && next > toCents(work.total) && next > toCents(work.paid)
}

/** An appointment the work was done in (linked from the appointment's panel). */
export type WorkTimelineAppointment = {
  id: string
  /** Wall-clock `YYYY-MM-DD` and `HH:mm`. */
  date: string
  startTime: string
  endTime: string
  status: AppointmentStatus
  notes: string | null
  doctor: { id: string; name: string }
}

/** Items (or teeth of an item) done on one day of the work. */
export type WorkTimelineItem = {
  workCategory: { id: string; name: string }
  /** The teeth added that day (all of a new item's teeth); empty for an item without teeth. */
  teeth: string[]
  /** The item itself is new that day (else only teeth were added to it). */
  isNew: boolean
}

/**
 * One thing that happened to a work: it was opened (with the items done that day), items were
 * added to it on another day, it was done in an appointment, or money changed hands (a payment or
 * a refund).
 */
export type WorkTimelineEvent =
  | { kind: 'opened'; at: string; items: WorkTimelineItem[] }
  | { kind: 'items-added'; items: WorkTimelineItem[] }
  | { kind: 'visit'; appointment: WorkTimelineAppointment }
  | { kind: 'payment'; payment: Payment }

/** One day of a work's timeline: what happened that day, in order. */
export type WorkTimelineDay = {
  /** Wall-clock `YYYY-MM-DD`. */
  date: string
  /** Opened first, then items added, appointments by start time, then payments as recorded. */
  events: WorkTimelineEvent[]
  /** Net paid (payments − refunds) by the end of this day. */
  paidToDate: number
}

/** `GET /works/:id/timeline`: the work's days, oldest first (upcoming appointments last). */
export type WorkTimeline = { workId: string; days: WorkTimelineDay[] }
