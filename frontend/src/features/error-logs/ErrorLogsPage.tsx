import { useState } from 'react'
import { Bug, CircleAlert, FilterX, OctagonAlert, RefreshCw, Siren } from 'lucide-react'

import {
  DataTablePagination,
  DateRangeFilter,
  FilterSelect,
  SearchInput,
  StatCard,
} from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { LOG_SORT_OPTIONS, useLogList } from '@/hooks/useLogList'
import { optionsOf } from '@/lib/options'
import { queryKeys } from '@/lib/query'
import {
  type ErrorLogListItem,
  type ErrorSeverity,
  type ErrorSource,
  type ErrorState,
  getErrorStats,
  listErrorLogs,
} from '@/services/errorLogs'

import { ErrorLogDetails } from './components/ErrorLogDetails'
import { ErrorLogsTable } from './components/ErrorLogsTable'
import { SEVERITY_LABELS, SOURCE_LABELS, STATE_LABELS } from './errorLabels'

const SOURCE_OPTIONS = optionsOf(SOURCE_LABELS)
const SEVERITY_OPTIONS = optionsOf(SEVERITY_LABELS)
const STATE_OPTIONS = optionsOf(STATE_LABELS)

/** SUPER portal · System errors — the inbox written by the system-error engine. */
export function ErrorLogsPage() {
  useDocumentTitle('System errors')

  const {
    page,
    limit,
    update,
    reset,
    hasFilters,
    q,
    sort,
    fromDay,
    toDay,
    filters: { source, severity, state },
    list: errors,
    stats,
    refresh,
  } = useLogList({
    filters: (get) => ({
      source: get('source') as ErrorSource | undefined,
      severity: get('severity') as ErrorSeverity | undefined,
      state: get('state') as ErrorState | undefined,
    }),
    listKey: queryKeys.errorLogs.list,
    list: listErrorLogs,
    statsKey: queryKeys.errorLogs.stats(),
    stats: getErrorStats,
  })
  const result = errors.data
  const statsData = stats.data

  const [selected, setSelected] = useState<ErrorLogListItem | null>(null)

  return (
    <PageContainer>
      <PageHeader
        title="System errors"
        description="Unexpected failures in the server, the screens, and background jobs."
        actions={
          <Button variant="outline" onClick={refresh} disabled={errors.isFetching}>
            <RefreshCw aria-hidden className={errors.isFetching ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      <section aria-label="Error summary" className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Open errors"
          value={statsData?.open}
          icon={CircleAlert}
          tone="warning"
          hint="Not yet marked as resolved"
        />
        <StatCard
          label="Critical open"
          value={statsData?.openCritical}
          icon={Siren}
          tone="danger"
        />
        <StatCard label="Last 24 hours" value={statsData?.last24h} icon={OctagonAlert} />
        <StatCard label="Total recorded" value={statsData?.total} icon={Bug} />
      </section>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div
            role="search"
            aria-label="Filter errors"
            className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center"
          >
            <SearchInput
              className="lg:w-64"
              label="Search errors"
              placeholder="Search message, code, path…"
              value={q ?? ''}
              onChange={(value) => update({ q: value })}
            />
            <FilterSelect
              label="Status"
              value={state}
              options={STATE_OPTIONS}
              onChange={(value) => update({ state: value })}
            />
            <FilterSelect
              label="Severity"
              value={severity}
              options={SEVERITY_OPTIONS}
              onChange={(value) => update({ severity: value })}
            />
            <FilterSelect
              label="Source"
              value={source}
              options={SOURCE_OPTIONS}
              onChange={(value) => update({ source: value })}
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
              options={LOG_SORT_OPTIONS}
              onChange={(value) => update({ sort: value === 'newest' ? undefined : value })}
            />
            {hasFilters ? (
              <Button variant="ghost" onClick={reset}>
                <FilterX aria-hidden />
                Reset
              </Button>
            ) : null}
          </div>

          <AsyncState error={!result ? (errors.error ?? undefined) : undefined} onRetry={refresh}>
            <ErrorLogsTable
              rows={result?.data}
              isLoading={errors.isFetching}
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

      <ErrorLogDetails log={selected} onClose={() => setSelected(null)} onChanged={refresh} />
    </PageContainer>
  )
}
