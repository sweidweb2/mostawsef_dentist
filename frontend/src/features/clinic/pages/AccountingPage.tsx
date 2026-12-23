import { dateOfKey, monthKey, parseMonthKey, toDateKey, toMonthKey } from '@shared/dates'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import {
  type AccountingBucket,
  type AccountingGroup,
  getAccountingSummary,
} from '@/services/accounting'

import { daysOfMonth, monthsOfYear, validMonthKey } from '../accounting/calendar'
import { accountingPeriodPath } from '../paths'
import { formatPrice } from '../settings/price'

/** start | center | end on wide screens; stacked and centered on narrow ones. */
const THREE_COLUMNS =
  'grid grid-cols-1 items-center justify-items-center gap-3 md:grid-cols-[1fr_auto_1fr] md:justify-items-stretch'

/** Badge colours of the year's totals: net (indigo), received (green), refunded (blue). */
const TOTAL_TONE = {
  net: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  received: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  refunded: 'border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-300',
} as const

const isGroup = (v: string | null): v is AccountingGroup => v === 'day' || v === 'month'

/**
 * Clinic · Accounting (public): the current year's money, per day (one month of day cards at a
 * time) or per month (12 cards). A card opens that day's or month's payments in detail.
 */
export function AccountingPage() {
  const { t, intl } = useI18n()
  useDocumentTitle(t('accounting.title'))
  const [params, setParams] = useSearchParams()

  const now = new Date()
  const view: AccountingGroup = isGroup(params.get('view'))
    ? (params.get('view') as AccountingGroup)
    : 'day'
  // The month in the URL when it is a real one of this year or before (a day or month of last
  // year links back to it, e.g. in January); else this month.
  const requestedMonth = validMonthKey(params.get('month'))
  const month =
    requestedMonth && parseMonthKey(requestedMonth)[0] <= now.getFullYear()
      ? requestedMonth
      : toMonthKey(now)
  // The carousel's arrows stay locked for now: the year is the one of the month shown.
  const year = parseMonthKey(month)[0]

  const summary = useQuery({
    queryKey: queryKeys.accounting.summary(year, view),
    queryFn: ({ signal }) => getAccountingSummary(year, view, signal),
  })
  const buckets = new Map(summary.data?.buckets.map((b) => [b.key, b]))

  const update = (next: Record<string, string>) =>
    setParams((prev) => {
      const merged = new URLSearchParams(prev)
      for (const [key, value] of Object.entries(next)) merged.set(key, value)
      return merged
    })

  const monthNumber = parseMonthKey(month)[1]
  const monthLabel = dateOfKey(month).toLocaleDateString(intl, { month: 'long', year: 'numeric' })

  return (
    <PageContainer>
      {/* Title at the start, the year in the middle (stacked on narrow screens). */}
      <div className={THREE_COLUMNS}>
        <PageHeader
          title={t('accounting.title')}
          description={t('accounting.description')}
          className="mb-0 text-center md:text-start"
        />
        <YearCarousel year={year} />
      </div>

      {/* The year's totals · the month (day view) · the view toggle. */}
      <div className={cn(THREE_COLUMNS, 'mb-2')} data-testid="accounting-toolbar">
        <div className="min-w-0">
          {summary.data ? <YearTotals totals={summary.data.totals} /> : null}
        </div>
        {view === 'day' ? (
          <div className="flex items-center justify-center gap-2">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t('accounting.previousMonth')}
              title={t('accounting.previousMonth')}
              disabled={monthNumber === 1}
              onClick={() => update({ month: monthKey(year, monthNumber - 1) })}
            >
              <ChevronLeft className="rtl:-scale-x-100" aria-hidden />
            </Button>
            <h2 className="min-w-40 text-center font-medium" aria-live="polite">
              {monthLabel}
            </h2>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t('accounting.nextMonth')}
              title={t('accounting.nextMonth')}
              disabled={monthNumber === 12}
              onClick={() => update({ month: monthKey(year, monthNumber + 1) })}
            >
              <ChevronRight className="rtl:-scale-x-100" aria-hidden />
            </Button>
          </div>
        ) : (
          <span aria-hidden />
        )}
        <Tabs
          value={view}
          onValueChange={(v) => update({ view: v as string })}
          className="justify-self-center md:justify-self-end"
        >
          <TabsList aria-label={t('accounting.view')}>
            <TabsTrigger value="day">{t('accounting.views.day')}</TabsTrigger>
            <TabsTrigger value="month">{t('accounting.views.month')}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <AsyncState
        isLoading={summary.isPending}
        error={summary.isFetching ? undefined : (summary.error ?? undefined)}
        onRetry={() => void summary.refetch()}
        loadingFallback={
          <GridSkeleton count={view === 'day' ? 31 : 12} label={t('common.loading')} />
        }
      >
        {view === 'day' ? (
          <section aria-label={t('accounting.days', { month: monthLabel })}>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {daysOfMonth(month).map((key) => (
                <PeriodCard
                  key={key}
                  periodKey={key}
                  bucket={buckets.get(key)}
                  isFuture={key > toDateKey(now)}
                  isCurrent={key === toDateKey(now)}
                  title={dateOfKey(key).toLocaleDateString(intl, { weekday: 'long' })}
                  big={dateOfKey(key).toLocaleDateString(intl, { day: 'numeric' })}
                />
              ))}
            </ul>
          </section>
        ) : (
          <section aria-label={t('accounting.months', { year })}>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {monthsOfYear(year).map((key) => (
                <PeriodCard
                  key={key}
                  periodKey={key}
                  bucket={buckets.get(key)}
                  isFuture={key > toMonthKey(now)}
                  isCurrent={key === toMonthKey(now)}
                  title={dateOfKey(key).toLocaleDateString(intl, { year: 'numeric' })}
                  big={dateOfKey(key).toLocaleDateString(intl, { month: 'long' })}
                />
              ))}
            </ul>
          </section>
        )}
      </AsyncState>
    </PageContainer>
  )
}

/** The year, with arrows for other years — disabled while accounting covers this year only. */
function YearCarousel({ year }: { year: number }) {
  const { t } = useI18n()
  return (
    <div
      className="flex items-center justify-center gap-1"
      role="group"
      aria-label={t('accounting.year')}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('accounting.previousYear')}
        title={t('accounting.yearLocked')}
        disabled
      >
        <ChevronLeft className="rtl:-scale-x-100" aria-hidden />
      </Button>
      <span className="min-w-16 text-center text-lg font-semibold tabular-nums" aria-current="true">
        {year}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('accounting.nextYear')}
        title={t('accounting.yearLocked')}
        disabled
      >
        <ChevronRight className="rtl:-scale-x-100" aria-hidden />
      </Button>
    </div>
  )
}

/** The year so far in one line: net, with what was received and refunded. */
function YearTotals({ totals }: { totals: { received: number; refunded: number; net: number } }) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  return (
    <dl className="flex flex-wrap justify-center gap-2 md:justify-start">
      {(
        [
          ['net', totals.net],
          ['received', totals.received],
          ['refunded', totals.refunded],
        ] as const
      ).map(([key, value]) => (
        <div
          key={key}
          data-stat={key}
          className={cn(
            'flex flex-col rounded-lg border px-2.5 py-1 leading-tight',
            TOTAL_TONE[key],
          )}
        >
          <dt className="text-[0.7rem] font-medium opacity-80">{t(`accounting.stats.${key}`)}</dt>
          <dd className="text-sm font-semibold tabular-nums">{money(value)}</dd>
        </div>
      ))}
    </dl>
  )
}

type PeriodCardProps = {
  periodKey: string
  bucket: AccountingBucket | undefined
  isFuture: boolean
  isCurrent: boolean
  /** Small line (weekday / year). */
  title: string
  /** Big line (day number / month name). */
  big: string
}

/** One day or month: its net money; opens its details. A future one is not a link. */
function PeriodCard({ periodKey, bucket, isFuture, isCurrent, title, big }: PeriodCardProps) {
  const { t, intl } = useI18n()
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{title}</span>
        {isCurrent ? (
          <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[0.65rem] font-medium text-primary">
            {t('accounting.today')}
          </span>
        ) : null}
      </span>
      <span className="text-2xl font-semibold tabular-nums">{big}</span>
      <span
        className={cn(
          'text-sm tabular-nums',
          bucket ? 'font-medium' : 'text-muted-foreground',
          bucket && bucket.net < 0 && 'text-sky-700 dark:text-sky-300',
        )}
      >
        {isFuture
          ? t('accounting.notYet')
          : bucket
            ? formatPrice(bucket.net, intl)
            : t('accounting.noPayments')}
      </span>
      {bucket ? (
        <span className="text-xs text-muted-foreground">
          {t('accounting.paymentsCount', { count: bucket.count })}
        </span>
      ) : null}
    </>
  )
  const className = cn(
    'flex h-full flex-col gap-1 rounded-xl border bg-card p-3 text-start',
    isCurrent && 'border-primary',
    bucket && !isFuture && 'bg-emerald-500/5',
  )
  return (
    <li data-period={periodKey} data-has-payments={Boolean(bucket) || undefined}>
      {isFuture ? (
        <div className={cn(className, 'opacity-50')} aria-disabled="true">
          {body}
        </div>
      ) : (
        <Link
          to={accountingPeriodPath(periodKey)}
          className={cn(
            className,
            'outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring',
          )}
        >
          {body}
        </Link>
      )}
    </li>
  )
}

function GridSkeleton({ count, label }: { count: number; label: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7"
    >
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-24 w-full rounded-xl" />
      ))}
    </div>
  )
}
