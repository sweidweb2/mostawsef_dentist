import type {
  PaymentInput,
  PaymentResult,
  PaymentsPage,
  PaymentUpdate,
  Work,
  WorkBalance,
  WorkInput,
  WorkSort,
  WorksPage,
} from '@shared/works'

import { apiRequest } from './api'

export type {
  Payment,
  PaymentInput,
  PaymentResult,
  PaymentsPage,
  PaymentType,
  PaymentUpdate,
  Work,
  WorkBalance,
  WorkInput,
  WorkSort,
  WorksPage,
} from '@shared/works'
export { balanceOf, maxPaymentAmount, maxRefundAmount, WORK_BALANCES } from '@shared/works'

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
const workUrl = (id: string) => `${BASE}/${encodeURIComponent(id)}`
const paymentUrl = (workId: string, paymentId: string) =>
  `${workUrl(workId)}/payments/${encodeURIComponent(paymentId)}`

/** Query string from the defined params only. */
function toQuery(params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  return query.toString()
}

export function listWorks(params: ListWorksParams, signal?: AbortSignal) {
  return apiRequest<WorksPage>(`${BASE}?${toQuery(params)}`, { signal })
}

export function getWork(id: string, signal?: AbortSignal) {
  return apiRequest<Work>(workUrl(id), { signal })
}

export function createWork(input: WorkInput) {
  return apiRequest<Work>(BASE, { method: 'POST', body: JSON.stringify(input) })
}

export function updateWork(id: string, input: Partial<WorkInput>) {
  return apiRequest<Work>(workUrl(id), { method: 'PATCH', body: JSON.stringify(input) })
}

export function deleteWork(id: string) {
  return apiRequest<void>(workUrl(id), { method: 'DELETE' })
}

export function listPayments(
  workId: string,
  params: { page: number; limit: number },
  signal?: AbortSignal,
) {
  return apiRequest<PaymentsPage>(`${workUrl(workId)}/payments?${toQuery(params)}`, { signal })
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
