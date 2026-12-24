import { Fragment, useEffect, useState } from 'react'
import { dateOfKey } from '@shared/dates'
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
import { Link, useParams, useSearchParams } from 'react-router-dom'

import { DataTablePagination, StatCard, TableBodyState } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { type AccountingWorkRow, getAccountingPeriod, periodRange } from '@/services/accounting'
import type { DoctorOption } from '@/services/appointments'

import { isDayKey } from '../accounting/calendar'
import { useDoctors } from '../doctors/useDoctors'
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
    ? dateOfKey(period).toLocaleDateString(
        intl,
        isDay
          ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
          : { month: 'long', year: 'numeric' },
      )
    : t('accounting.title')
  useDocumentTitle(`${title} · ${t('accounting.title')}`)

  // The doctor filter lives in the URL (`?doctor=<id>`), so a reload or a shared link keeps it.
  const [searchParams, setSearchParams] = useSearchParams()
  const doctorId = searchParams.get('doctor') || undefined
  const { doctors: allDoctors, isLoading: doctorsLoading, error: doctorsError } = useDoctors()
  // A filter on a doctor that doesn't exist (an old or edited link) is dropped, so the page
  // never shows a filtered view with no tab selected. A filtered period waits for the doctors
  // (if they fail to load, the filter is kept and the server decides).
  const unknownDoctor =
    doctorId !== undefined &&
    !doctorsLoading &&
    !doctorsError &&
    !allDoctors.some((d) => d.id === doctorId)
  const waitsForDoctors = doctorId !== undefined && (doctorsLoading || unknownDoctor)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const params = { period, page, limit, doctorId }
  const data = useQuery({
    queryKey: queryKeys.accounting.period(params),
    queryFn: ({ signal }) => getAccountingPeriod(params, signal),
    placeholderData: keepPreviousData,
    enabled: isValid && !waitsForDoctors,
  })
  const totals = data.data?.totals

  function filterDoctor(id: string) {
    setPage(1)
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (id) next.set('doctor', id)
        else next.delete('doctor')
        return next
      },
      { replace: true },
    )
  }
  useEffect(() => {
    if (!unknownDoctor) return
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('doctor')
        return next
      },
      { replace: true },
    )
  }, [unknownDoctor, setSearchParams])

  // The filtered doctor stays a tab even with no money in the period (its totals are zeros).
  const doctorTabs =
    data.data && doctorId && !data.data.doctors.some((d) => d.id === doctorId)
      ? [...data.data.doctors, ...allDoctors.filter((d) => d.id === doctorId)]
      : data.data?.doctors
  const money = (n: number) => formatPrice(n, intl)

  // Back to the same view: a day returns to its month's days, a month to the months (of its
  // year, which may be last year's).
  const back = `${CLINIC_PATHS.accounting}?${
    isDay ? `view=day&month=${period.slice(0, 7)}` : `view=month&month=${period}`
  }`

  return (
    // At least the window's height above the clinic's bottom bar (its main has pb-20), so a short
    // table keeps its pagination at the bottom of the screen; a long one pushes it down after the
    // last row.
    <PageContainer className="flex min-h-[calc(100svh-5rem)] flex-col">
      <Link to={back} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'w-fit')}>
        <ArrowLeft className="rtl:-scale-x-100" aria-hidden />
        {t('accounting.back')}
      </Link>
      <PageHeader title={title} />

      {!isValid ? (
        <p className="text-sm text-muted-foreground">{t('accounting.invalidPeriod')}</p>
      ) : (
        <>
          <DoctorTabs doctors={doctorTabs} value={doctorId ?? ''} onChange={filterDoctor} />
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
            <PeriodTable
              rows={data.data?.rows.data}
              isLoading={data.isFetching || waitsForDoctors}
            />
            {data.data && data.data.rows.meta.total > 0 ? (
              <DataTablePagination
                className="mt-auto pt-3"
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

/**
 * All doctors, or one: the doctors who had money in the period (a filtered doctor stays listed).
 * Hidden only when nobody had money in the period.
 */
function DoctorTabs({
  doctors,
  value,
  onChange,
}: {
  doctors: DoctorOption[] | undefined
  value: string
  onChange: (doctorId: string) => void
}) {
  const { t } = useI18n()
  if (!doctors || (doctors.length === 0 && !value)) return null
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as string)} className="mb-4 items-center">
      {/* Many doctors wrap onto more lines (no scrollbar). */}
      <TabsList
        aria-label={t('accounting.doctorFilter')}
        className="max-w-full flex-wrap group-data-horizontal/tabs:h-auto"
      >
        <TabsTrigger value="" className="h-7 flex-none">
          {t('accounting.allDoctors')}
        </TabsTrigger>
        {doctors.map((doctor) => (
          <TabsTrigger key={doctor.id} value={doctor.id} className="h-7 flex-none">
            {doctor.name}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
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
