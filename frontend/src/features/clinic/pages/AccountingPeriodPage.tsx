import { Fragment, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import {
  ArrowLeft,
  ChevronDown,
  ClipboardList,
  HandCoins,
  Receipt,
  Undo2,
  Wallet,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import { DataTablePagination, StatCard, TableBodyState } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { type AccountingWorkRow, getAccountingPeriod, periodRange } from '@/services/accounting'

import { dateOf, isDayKey } from '../accounting/calendar'
import { CLINIC_PATHS, patientPath } from '../paths'
import { formatDateKey } from '../patients/format'
import { formatPrice } from '../settings/price'
import { workTitle } from '../works/workItems'

const COLUMNS = 5

/** Clinic · Accounting of one day or month: totals, then each work paid in it (expandable). */
export function AccountingPeriodPage() {
  const { t, intl } = useI18n()
  const period = useParams().period ?? ''
  const isValid = periodRange(period) !== null
  const isDay = isDayKey(period)
  const title = isValid
    ? dateOf(period).toLocaleDateString(
        intl,
        isDay
          ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
          : { month: 'long', year: 'numeric' },
      )
    : t('accounting.title')
  useDocumentTitle(`${title} · ${t('accounting.title')}`)

  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const params = { period, page, limit }
  const data = useQuery({
    queryKey: queryKeys.accounting.period(params),
    queryFn: ({ signal }) => getAccountingPeriod(params, signal),
    placeholderData: keepPreviousData,
    enabled: isValid,
  })
  const totals = data.data?.totals
  const money = (n: number) => formatPrice(n, intl)

  // Back to the same view: a day returns to its month's days, a month to the months.
  const back = `${CLINIC_PATHS.accounting}?${
    isDay ? `view=day&month=${period.slice(0, 7)}` : 'view=month'
  }`

  return (
    <PageContainer>
      <Link to={back} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'w-fit')}>
        <ArrowLeft className="rtl:-scale-x-100" aria-hidden />
        {t('accounting.back')}
      </Link>
      <PageHeader title={title} />

      {!isValid ? (
        <p className="text-sm text-muted-foreground">{t('accounting.invalidPeriod')}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label={t('accounting.stats.net')}
              value={totals ? money(totals.net) : undefined}
              icon={Wallet}
            />
            <StatCard
              label={t('accounting.stats.received')}
              value={totals ? money(totals.received) : undefined}
              icon={HandCoins}
              tone="success"
              hint={totals ? t('accounting.paymentsCount', { count: totals.count }) : undefined}
            />
            <StatCard
              label={t('accounting.stats.refunded')}
              value={totals ? money(totals.refunded) : undefined}
              icon={Undo2}
              tone="warning"
            />
            <StatCard label={t('accounting.stats.works')} value={totals?.works} icon={Receipt} />
          </div>

          <AsyncState
            isLoading={false}
            error={data.isFetching ? undefined : (data.error ?? undefined)}
            onRetry={() => void data.refetch()}
          >
            <PeriodTable rows={data.data?.rows.data} isLoading={data.isFetching} />
            {data.data && data.data.rows.meta.total > 0 ? (
              <DataTablePagination
                page={page}
                limit={limit}
                total={data.data.rows.meta.total}
                onPageChange={setPage}
                onLimitChange={(next) => {
                  setLimit(next)
                  setPage(1)
                }}
              />
            ) : null}
          </AsyncState>
        </>
      )}
    </PageContainer>
  )
}

/** Each work paid in the period: its total and what was paid in the period; opens its details. */
function PeriodTable({
  rows,
  isLoading,
}: {
  rows: AccountingWorkRow[] | undefined
  isLoading: boolean
}) {
  const { t, intl } = useI18n()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const money = (n: number) => formatPrice(n, intl)
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <Table aria-label={t('accounting.table.label')} aria-busy={isLoading}>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <span className="sr-only">{t('common.open')}</span>
          </TableHead>
          <TableHead>{t('accounting.table.work')}</TableHead>
          <TableHead>{t('accounting.table.patient')}</TableHead>
          <TableHead className="text-end">{t('accounting.table.total')}</TableHead>
          <TableHead className="text-end">{t('accounting.table.paidInPeriod')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBodyState
        rows={rows}
        isLoading={isLoading}
        columns={COLUMNS}
        skeletonRows={5}
        emptyIcon={ClipboardList}
        emptyText={t('accounting.table.empty')}
      >
        {(items) =>
          items.map((row) => {
            const name = workTitle(row.work)
            const isOpen = open.has(row.work.id)
            const detailsId = `work-details-${row.work.id}`
            return (
              <Fragment key={row.work.id}>
                <TableRow data-work={row.work.id}>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-expanded={isOpen}
                      aria-controls={detailsId}
                      aria-label={t(
                        isOpen ? 'accounting.table.hideDetails' : 'accounting.table.showDetails',
                        { name },
                      )}
                      onClick={() => toggle(row.work.id)}
                    >
                      <ChevronDown
                        className={cn(
                          'transition-transform',
                          !isOpen && '-rotate-90 rtl:rotate-90',
                        )}
                        aria-hidden
                      />
                    </Button>
                  </TableCell>
                  <TableCell className="max-w-64">
                    <span className="block truncate font-medium" title={name}>
                      {name}
                    </span>
                    <span className="text-xs text-muted-foreground">{row.work.doctor.name}</span>
                  </TableCell>
                  <TableCell className="max-w-56">
                    <Link
                      to={patientPath(row.work.patientId)}
                      className="block truncate hover:underline"
                    >
                      {row.work.patient.fullName}
                    </Link>
                    <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
                      {row.work.patient.fileNumber}
                    </bdi>
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{money(row.work.total)}</TableCell>
                  <TableCell
                    className={cn(
                      'text-end font-medium tabular-nums',
                      row.net < 0 && 'text-sky-700 dark:text-sky-300',
                    )}
                  >
                    {money(row.net)}
                  </TableCell>
                </TableRow>
                {isOpen ? (
                  <TableRow id={detailsId} className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={COLUMNS} className="whitespace-normal">
                      <WorkDetails row={row} />
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            )
          })
        }
      </TableBodyState>
    </Table>
  )
}

/** Inside an opened row: the work's items, and its payments/refunds in the period. */
function WorkDetails({ row }: { row: AccountingWorkRow }) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  return (
    <div className="grid gap-4 py-2 md:grid-cols-2">
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{t('accounting.table.items')}</h3>
        <ul className="flex flex-col divide-y rounded-lg border bg-card text-sm">
          {row.work.items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="font-medium">{item.workCategory.name}</span>
                <span className="ms-2 text-xs text-muted-foreground tabular-nums">
                  <bdi dir="ltr">
                    {item.quantity} × {money(item.price)}
                  </bdi>
                </span>
              </span>
              <span className="tabular-nums">{money(item.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t('accounting.table.payments')}
        </h3>
        <ul className="flex flex-col divide-y rounded-lg border bg-card text-sm">
          {row.payments.map((payment) => (
            <li key={payment.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="flex min-w-0 items-center gap-2">
                <span className="text-muted-foreground">{formatDateKey(payment.paidAt, intl)}</span>
                <Badge variant={payment.type === 'REFUND' ? 'outline' : 'secondary'}>
                  {payment.type === 'REFUND'
                    ? t('accounting.table.refund')
                    : t('accounting.table.payment')}
                </Badge>
                {payment.notes ? (
                  <span className="truncate text-xs text-muted-foreground" dir="auto">
                    {payment.notes}
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  'tabular-nums',
                  payment.type === 'REFUND' && 'text-sky-700 dark:text-sky-300',
                )}
              >
                {payment.type === 'REFUND' ? '−' : ''}
                {money(payment.amount)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
