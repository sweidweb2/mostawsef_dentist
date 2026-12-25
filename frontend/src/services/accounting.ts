import type {
  AccountingGroup,
  AccountingPeriod,
  AccountingSettings,
  AccountingSummary,
  Settlement,
  SettlementDetails,
  SettlementInput,
  SettlementsPeriod,
} from '@shared/accounting'

import { apiRequest } from './api'
import { toQueryString } from './url'

export type {
  AccountingBucket,
  AccountingGroup,
  AccountingPeriod,
  AccountingSettings,
  AccountingSummary,
  AccountingTotals,
  AccountingWorkRow,
  Settlement,
  SettlementDetails,
  SettlementInput,
  SettlementSnapshot,
  SettlementsPeriod,
  SettlementTotals,
} from '@shared/accounting'
export {
  centerPercentOf,
  DEFAULT_DOCTOR_PERCENT,
  periodRange,
  settlementShares,
} from '@shared/accounting'

const BASE = '/accounting'

/** A year's money per day or per month (only days/months with payments). */
export function getAccountingSummary(year: number, group: AccountingGroup, signal?: AbortSignal) {
  return apiRequest<AccountingSummary>(`${BASE}/summary?${toQueryString({ year, group })}`, {
    signal,
  })
}

/** One day (`YYYY-MM-DD`) or month (`YYYY-MM`): totals and its works, paged; one doctor's if given. */
export function getAccountingPeriod(
  params: { period: string; page: number; limit: number; doctorId?: string },
  signal?: AbortSignal,
) {
  return apiRequest<AccountingPeriod>(`${BASE}/period?${toQueryString(params)}`, { signal })
}

/** The clinic's default doctor share (the center gets the rest of 100). */
export function getAccountingSettings(signal?: AbortSignal) {
  return apiRequest<AccountingSettings>(`${BASE}/settings`, { signal })
}

export function saveAccountingSettings(settings: AccountingSettings) {
  return apiRequest<AccountingSettings>(`${BASE}/settings`, {
    method: 'PUT',
    body: JSON.stringify(settings),
  })
}

/** Settlements of a day or month (one doctor's if given), newest day first; active before voided. */
export function getSettlements(
  params: { period: string; page: number; limit: number; doctorId?: string },
  signal?: AbortSignal,
) {
  return apiRequest<SettlementsPeriod>(`${BASE}/settlements?${toQueryString(params)}`, { signal })
}

/** One settlement with the snapshot it was saved with. */
export function getSettlement(id: string, signal?: AbortSignal) {
  return apiRequest<SettlementDetails>(`${BASE}/settlements/${encodeURIComponent(id)}`, { signal })
}

/** Settles a doctor's day: the API reads the total from that day's payments. */
export function createSettlement(input: SettlementInput) {
  return apiRequest<Settlement>(`${BASE}/settlements`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function voidSettlement(id: string, reason: string) {
  return apiRequest<Settlement>(`${BASE}/settlements/${encodeURIComponent(id)}/void`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}
