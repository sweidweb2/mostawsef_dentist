import type { AccountingGroup, AccountingPeriod, AccountingSummary } from '@shared/accounting'

import { apiRequest } from './api'
import { toQueryString } from './url'

export type {
  AccountingBucket,
  AccountingGroup,
  AccountingPeriod,
  AccountingSummary,
  AccountingTotals,
  AccountingWorkRow,
} from '@shared/accounting'
export { periodRange } from '@shared/accounting'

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
