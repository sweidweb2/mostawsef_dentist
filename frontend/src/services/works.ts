import {
  type DeleteWorkQuery,
  type PatientTeeth,
  type PaymentInput,
  type PaymentResult,
  type PaymentsPage,
  type PaymentUpdate,
  toCents,
  type ToothHistoryPage,
  type Work,
  type WorkBalance,
  type WorkInput,
  type WorkSort,
  type WorksPage,
  type WorkTimeline,
  type WorkUpdate,
} from '@shared/works'

import { apiRequest } from './api'
import { toQueryString, withId } from './url'

export type { ToothHistoryEntry } from '@shared/teeth'
export type {
  PatientTeeth,
  Payment,
  PaymentInput,
  PaymentResult,
  PaymentsPage,
  PaymentType,
  PaymentUpdate,
  ToothHistoryPage,
  Work,
  WorkBalance,
  WorkInput,
  WorkItem,
  WorkItemInput,
  WorkSort,
  WorksPage,
  WorkTimeline,
  WorkTimelineAppointment,
  WorkTimelineDay,
  WorkTimelineEvent,
  WorkTimelineItem,
  WorkUpdate,
} from '@shared/works'
export {
  balanceOf,
  itemsTotal,
  MAX_ITEM_QUANTITY,
  MAX_WORK_ITEMS,
  maxPaymentAmount,
  maxRefundAmount,
  WORK_BALANCES,
} from '@shared/works'

/** Filters are AND-ed; `search` matches the patient's name or file number. */
export type ListWorksParams = {
  page: number
  limit: number
  patientId?: string
  doctorId?: string
  workCategoryId?: string
  balance?: WorkBalance
  search?: string
  sort?: WorkSort
}

const BASE = '/works'
const workUrl = (id: string) => withId(BASE, id)
const paymentUrl = (workId: string, paymentId: string) =>
  withId(`${workUrl(workId)}/payments`, paymentId)

export function listWorks(params: ListWorksParams, signal?: AbortSignal) {
  return apiRequest<WorksPage>(`${BASE}?${toQueryString(params)}`, { signal })
}

export function getWork(id: string, signal?: AbortSignal) {
  return apiRequest<Work>(workUrl(id), { signal })
}

/** What happened to the work, day by day: opened, its appointments, its payments. */
export function getWorkTimeline(id: string, signal?: AbortSignal) {
  return apiRequest<WorkTimeline>(`${workUrl(id)}/timeline`, { signal })
}

export function createWork(input: WorkInput) {
  return apiRequest<Work>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

/** `appointmentId`: edited from that appointment, so new items are done on its day. */
export function updateWork(id: string, input: WorkUpdate) {
  return apiRequest<Work>(workUrl(id), { method: 'PATCH', body: JSON.stringify(input) })
}

/**
 * Deletes the work with its payments and its links to appointments. `shown` is what the
 * confirmation showed: the API refuses (`WORK_PAYMENTS_CHANGED`) when the payments changed since.
 */
export function deleteWork(id: string, shown: { paymentCount: number; paid: number }) {
  const query: DeleteWorkQuery = { payments: shown.paymentCount, cents: toCents(shown.paid) }
  return apiRequest<void>(`${workUrl(id)}?${toQueryString(query)}`, { method: 'DELETE' })
}

/** The patient's teeth that have any treatment recorded. */
export function getPatientTeeth(patientId: string, signal?: AbortSignal) {
  return apiRequest<PatientTeeth>(`${BASE}/teeth?${toQueryString({ patientId })}`, { signal })
}

/** Every treatment of one tooth of the patient, newest first. */
export function listToothHistory(
  params: { patientId: string; tooth: string; page: number; limit: number },
  signal?: AbortSignal,
) {
  return apiRequest<ToothHistoryPage>(`${BASE}/teeth/history?${toQueryString(params)}`, {
    signal,
  })
}

export function listPayments(
  workId: string,
  params: { page: number; limit: number },
  signal?: AbortSignal,
) {
  return apiRequest<PaymentsPage>(`${workUrl(workId)}/payments?${toQueryString(params)}`, {
    signal,
  })
}

export function createPayment(workId: string, input: PaymentInput) {
  return apiRequest<PaymentResult>(`${workUrl(workId)}/payments`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function updatePayment(workId: string, paymentId: string, input: PaymentUpdate) {
  return apiRequest<PaymentResult>(paymentUrl(workId, paymentId), {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function deletePayment(workId: string, paymentId: string) {
  return apiRequest<PaymentResult>(paymentUrl(workId, paymentId), { method: 'DELETE' })
}
