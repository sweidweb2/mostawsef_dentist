import type { LogSort } from '@shared/logs'
import type { Page } from '@shared/page'
import { keepPreviousData, type QueryKey, useQuery } from '@tanstack/react-query'

import { dayRangeToIso } from '@/components/data-table'

import { useListSearchParams } from './useListSearchParams'

export const LOG_SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
]

/** Fields every log list query has: page, search, a day window (as ISO date-times), sort. */
export type LogListQuery = {
  page: number
  limit: number
  q?: string
  sort: LogSort
  from?: string
  to?: string
}

type UseLogListOptions<Filters, Row, Stats> = {
  /** The page's own filters, read from the URL. */
  filters: (get: (key: string) => string | undefined) => Filters
  listKey: (query: LogListQuery & Filters) => QueryKey
  list: (query: LogListQuery & Filters, signal: AbortSignal) => Promise<Page<Row>>
  statsKey: QueryKey
  stats: (signal: AbortSignal) => Promise<Stats>
}

/**
 * State of a SUPER log page (activity, system errors): the filters live in the URL, the list
 * keeps the previous page on screen while the next one loads, and `refresh` reloads both the
 * list and the summary cards.
 */
export function useLogList<Filters extends object, Row, Stats>(
  options: UseLogListOptions<Filters, Row, Stats>,
) {
  const params = useListSearchParams()
  const { page, limit, get } = params
  const q = get('q')
  const sort = (get('sort') as LogSort | undefined) ?? 'newest'
  const fromDay = get('from')
  const toDay = get('to')
  const filters = options.filters(get)

  const query = { page, limit, q, sort, ...dayRangeToIso(fromDay, toDay), ...filters }
  const list = useQuery({
    queryKey: options.listKey(query),
    queryFn: ({ signal }) => options.list(query, signal),
    placeholderData: keepPreviousData,
  })
  const stats = useQuery({
    queryKey: options.statsKey,
    queryFn: ({ signal }) => options.stats(signal),
  })

  const refresh = () => {
    void list.refetch()
    void stats.refetch()
  }

  return { ...params, q, sort, fromDay, toDay, filters, list, stats, refresh }
}
