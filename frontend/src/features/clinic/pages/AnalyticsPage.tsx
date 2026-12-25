import { useMemo, useState } from 'react'
import { daysInMonth, shiftMonth, toMonthKey } from '@shared/dates'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ChevronLeft, ChevronRight, Stethoscope } from 'lucide-react'

import { FilterSelect } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { getDoctorsMonthStats } from '@/services/doctors'

import { emptyStatusCounts } from '../appointments/status'
import { DoctorStatsChart } from '../doctors/DoctorStatsChart'
import { DoctorWorkStats } from '../doctors/DoctorWorkStats'
import { formatMonth } from '../doctors/month'
import { useDoctors } from '../doctors/useDoctors'

/**
 * Clinic · Analytics (public) — one doctor, one month at a time: appointments per day, and works
 * per work category.
 */
export function AnalyticsPage() {
  const { t, intl } = useI18n()
  useDocumentTitle(t('analytics.title'))

  const { doctors, isLoading, error, reload } = useDoctors()
  const [month, setMonth] = useState(() => toMonthKey(new Date()))

  const stats = useQuery({
    queryKey: queryKeys.doctors.stats(month),
    queryFn: ({ signal }) => getDoctorsMonthStats(month, signal),
  })

  // The chosen doctor, or the first one (also when the chosen doctor is no longer listed).
  const [doctorId, setDoctorId] = useState<string>()
  const doctor = doctors.find((d) => d.id === doctorId) ?? doctors[0]
  const doctorOptions = useMemo(
    () => doctors.map((d) => ({ value: d.id, label: d.name })),
    [doctors],
  )

  const zeros = useMemo(() => emptyStatusCounts(daysInMonth(month)), [month])
  const counts = stats.data?.data.find((s) => s.doctorId === doctor?.id)?.counts ?? zeros
  const isCurrentMonth = month === toMonthKey(new Date())

  return (
    <PageContainer>
      <PageHeader title={t('analytics.title')} description={t('analytics.description')} />

      <AsyncState
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        loadingFallback={<AnalyticsSkeleton label={t('common.loading')} />}
      >
        {!doctor ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
              <Stethoscope className="size-8 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">{t('doctors.empty')}</p>
              <p className="text-sm text-muted-foreground">{t('doctors.emptyHint')}</p>
            </CardContent>
          </Card>
        ) : (
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                aria-label={t('doctors.previousMonth')}
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
              >
                <ChevronLeft aria-hidden className="rtl:-scale-x-100" />
              </Button>
              <h2 className="min-w-36 text-center font-medium" aria-live="polite">
                {formatMonth(month, intl)}
              </h2>
              <Button
                variant="outline"
                size="icon"
                aria-label={t('doctors.nextMonth')}
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
              >
                <ChevronRight aria-hidden className="rtl:-scale-x-100" />
              </Button>
              {!isCurrentMonth ? (
                <Button variant="ghost" onClick={() => setMonth(toMonthKey(new Date()))}>
                  {t('doctors.thisMonth')}
                </Button>
              ) : null}
              <FilterSelect
                label={t('analytics.doctor')}
                value={doctor.id}
                options={doctorOptions}
                onChange={(id) => id && setDoctorId(id)}
                allLabel={null}
                className="w-full sm:ms-auto sm:w-56"
              />
            </div>

            {stats.isError ? (
              <AsyncState error={stats.error} onRetry={() => void stats.refetch()}>
                {null}
              </AsyncState>
            ) : (
              <Card
                aria-busy={stats.isFetching}
                className={cn('transition-opacity', stats.isFetching && 'opacity-50')}
              >
                <CardHeader>
                  <CardTitle>{doctor.name}</CardTitle>
                </CardHeader>
                <CardContent>
                  <DoctorStatsChart month={month} label={doctor.name} counts={counts} />
                </CardContent>
              </Card>
            )}

            <DoctorWorkStats doctorId={doctor.id} month={month} />
          </div>
        )}
      </AsyncState>
    </PageContainer>
  )
}

/** Month switcher, doctor picker and the chart card at their real size, so the page doesn't jump. */
function AnalyticsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="size-8" />
        <Skeleton className="h-5 w-36" />
        <Skeleton className="size-8" />
        <Skeleton className="h-8 w-full sm:ms-auto sm:w-56" />
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  )
}
