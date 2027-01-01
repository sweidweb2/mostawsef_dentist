import { useEffect, useState } from 'react'
import { dateOfKey } from '@shared/dates'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ArrowLeft, ClipboardList, HandCoins, Receipt, Undo2, Wallet } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'

import { DataTablePagination, StatCard } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { buttonVariants } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { getAccountingPeriod, periodRange } from '@/services/accounting'
import type { DoctorOption } from '@/services/appointments'

import { isDayKey } from '../accounting/calendar'
import { PeriodTable } from '../accounting/PeriodTable'
import { SettlementPanel } from '../accounting/SettlementPanel'
import { SettlementsSection } from '../accounting/SettlementsSection'
import { CollapsibleCard } from '../components/CollapsibleCard'
import { useDoctors } from '../doctors/useDoctors'
import { CLINIC_PATHS } from '../paths'
import { formatPrice } from '../settings/price'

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
  // A day is settled per doctor: with one picked, its settle panel; otherwise the list.
  const settleDoctor = isDay && doctorId ? doctorTabs?.find((d) => d.id === doctorId) : undefined
  // The previous doctor's totals (kept while the next load) must never fill the locked total.
  const liveNet = data.isPlaceholderData || data.isFetching ? undefined : totals?.net

  // Back to the same view: a day returns to its month's days, a month to the months (of its
  // year, which may be last year's).
  const back = `${CLINIC_PATHS.accounting}?${
    isDay ? `view=day&month=${period.slice(0, 7)}` : `view=month&month=${period}`
  }`

  return (
    <PageContainer className="flex flex-col">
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
          {settleDoctor ? (
            <SettlementPanel day={period} doctor={settleDoctor} net={liveNet} />
          ) : isDay && doctorTabs && doctorTabs.length > 0 ? (
            <p className="mb-4 text-sm text-muted-foreground">
              {t('accounting.settlement.pickDoctor')}
            </p>
          ) : null}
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

          <div className="mt-6 flex flex-col gap-4">
            <CollapsibleCard
              id="accounting.works"
              title={t('accounting.table.title')}
              icon={ClipboardList}
              summary={
                data.data
                  ? t('accounting.table.count', { count: data.data.rows.meta.total })
                  : undefined
              }
              footer={
                data.data && data.data.rows.meta.total > 0 ? (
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
                ) : undefined
              }
            >
              <AsyncState
                isLoading={false}
                error={data.isFetching ? undefined : (data.error ?? undefined)}
                onRetry={() => void data.refetch()}
              >
                <PeriodTable
                  rows={data.data?.rows.data}
                  isLoading={data.isFetching || waitsForDoctors}
                />
              </AsyncState>
            </CollapsibleCard>
            {settleDoctor ? null : <SettlementsSection period={period} doctorId={doctorId} />}
          </div>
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
