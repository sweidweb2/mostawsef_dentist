import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Activity, CircleX, FilterX, History, RefreshCw, Users } from 'lucide-react'

import {
  DataTablePagination,
  DateRangeFilter,
  dayRangeToIso,
  FilterSelect,
  SearchInput,
  StatCard,
} from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useListSearchParams } from '@/hooks/useListSearchParams'
import { queryKeys } from '@/lib/query'
import {
  type ActivityLog,
  type ActivityOutcome,
  getActivityStats,
  listActivityLogs,
  type LogSort,
} from '@/services/activityLogs'

import { OUTCOME_LABELS } from './activityLabels'
import { ActivityLogDetails } from './components/ActivityLogDetails'
import { ActivityLogsTable } from './components/ActivityLogsTable'

const OUTCOME_OPTIONS = (Object.keys(OUTCOME_LABELS) as ActivityOutcome[]).map((value) => ({
  value,
  label: OUTCOME_LABELS[value],
}))

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
]

/** SUPER portal · Activity logs — the audit trail written by the activity engine. */
export function ActivityLogsPage() {
  useDocumentTitle('Activity logs')

  const { page, limit, get, update, reset, hasFilters } = useListSearchParams()
  const q = get('q')
  const action = get('action')
  const outcome = get('outcome') as ActivityOutcome | undefined
  const sort = (get('sort') as LogSort | undefined) ?? 'newest'
  const fromDay = get('from')
  const toDay = get('to')

  const query = {
    page,
    limit,
    q,
    action,
    outcome,
    sort,
    ...dayRangeToIso(fromDay, toDay),
  }
  // Previous page stays on screen while the next one loads.
  const logs = useQuery({
    queryKey: queryKeys.activityLogs.list(query),
    queryFn: ({ signal }) => listActivityLogs(query, signal),
    placeholderData: keepPreviousData,
  })
  const result = logs.data

  const stats = useQuery({
    queryKey: queryKeys.activityLogs.stats(),
    queryFn: ({ signal }) => getActivityStats(signal),
  })
  const statsData = stats.data

  const actionOptions = useMemo(
    () => (statsData?.actions ?? []).map((value) => ({ value, label: value })),
    [statsData],
  )

  const [selected, setSelected] = useState<ActivityLog | null>(null)

  const refresh = () => {
    void logs.refetch()
    void stats.refetch()
  }

  return (
    <PageContainer>
      <PageHeader
        title="Activity logs"
        description="Who did what in the app: sign-ins, clinic changes, and system jobs."
        actions={
          <Button variant="outline" onClick={refresh} disabled={logs.isFetching}>
            <RefreshCw aria-hidden className={logs.isFetching ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      <section
        aria-label="Activity summary"
        className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard label="Total events" value={statsData?.total} icon={History} />
        <StatCard label="Last 24 hours" value={statsData?.last24h} icon={Activity} tone="success" />
        <StatCard
          label="Failed (24h)"
          value={statsData?.failed24h}
          icon={CircleX}
          tone="danger"
          hint="Failed sign-ins and denied actions"
        />
        <StatCard
          label="Active users (24h)"
          value={statsData?.activeUsers24h}
          icon={Users}
          tone="warning"
        />
      </section>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div
            role="search"
            aria-label="Filter activity"
            className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center"
          >
            <SearchInput
              className="lg:w-64"
              label="Search activity"
              placeholder="Search action, user, record, IP…"
              value={q ?? ''}
              onChange={(value) => update({ q: value })}
            />
            <FilterSelect
              label="Action"
              value={action}
              options={actionOptions}
              onChange={(value) => update({ action: value })}
            />
            <FilterSelect
              label="Outcome"
              value={outcome}
              options={OUTCOME_OPTIONS}
              onChange={(value) => update({ outcome: value })}
            />
            <DateRangeFilter
              from={fromDay}
              to={toDay}
              onChange={(range) => update({ from: range.from, to: range.to })}
            />
            <FilterSelect
              label="Sort"
              value={sort}
              allLabel={null}
              options={SORT_OPTIONS}
              onChange={(value) => update({ sort: value === 'newest' ? undefined : value })}
            />
            {hasFilters ? (
              <Button variant="ghost" onClick={reset}>
                <FilterX aria-hidden />
                Reset
              </Button>
            ) : null}
          </div>

          <AsyncState error={!result ? (logs.error ?? undefined) : undefined} onRetry={refresh}>
            <ActivityLogsTable
              rows={result?.data}
              isLoading={logs.isFetching}
              onOpen={setSelected}
            />
            {result ? (
              <DataTablePagination
                page={page}
                limit={limit}
                total={result.meta.total}
                onPageChange={(next) => update({ page: next })}
                onLimitChange={(next) => update({ limit: next })}
              />
            ) : null}
          </AsyncState>
        </CardContent>
      </Card>

      <ActivityLogDetails log={selected} onClose={() => setSelected(null)} />
    </PageContainer>
  )
}
