import { useMemo, useState } from 'react'
import { daysInMonth, shiftMonth, toMonthKey } from '@shared/dates'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ChevronLeft, ChevronRight, Stethoscope } from 'lucide-react'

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
import { formatMonth } from '../doctors/month'
import { useDoctors } from '../doctors/useDoctors'

/** Clinic · Analytics (public) — each doctor's appointments per day, for one month at a time. */
export function AnalyticsPage() {
  const { t, intl } = useI18n()
  useDocumentTitle(t('analytics.title'))

  const { doctors, isLoading, error, reload } = useDoctors()
  const [month, setMonth] = useState(() => toMonthKey(new Date()))

  const stats = useQuery({
    queryKey: queryKeys.doctors.stats(month),
    queryFn: ({ signal }) => getDoctorsMonthStats(month, signal),
  })

  const countsByDoctor = useMemo(
    () => new Map(stats.data?.data.map((s) => [s.doctorId, s.counts])),
    [stats.data],
  )
  const zeros = useMemo(() => emptyStatusCounts(daysInMonth(month)), [month])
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
        {doctors.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
              <Stethoscope className="size-8 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">{t('doctors.empty')}</p>
              <p className="text-sm text-muted-foreground">{t('doctors.emptyHint')}</p>
            </CardContent>
          </Card>
        ) : (
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-2">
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
            </div>

            {stats.isError ? (
              <AsyncState error={stats.error} onRetry={() => void stats.refetch()}>
                {null}
              </AsyncState>
            ) : (
              <ul
                aria-label={t('doctors.perDoctor')}
                aria-busy={stats.isFetching}
                className={cn(
                  'flex flex-col gap-4 transition-opacity',
                  stats.isFetching && 'opacity-50',
                )}
              >
                {doctors.map((doctor) => (
                  <li key={doctor.id}>
                    <Card>
                      <CardHeader>
                        <CardTitle>{doctor.name}</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <DoctorStatsChart
                          month={month}
                          label={doctor.name}
                          counts={countsByDoctor.get(doctor.id) ?? zeros}
                        />
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </AsyncState>
    </PageContainer>
  )
}

/** Month switcher + doctor chart cards at their real height, so the page doesn't jump on load. */
function AnalyticsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <Skeleton className="size-8" />
        <Skeleton className="h-5 w-36" />
        <Skeleton className="size-8" />
      </div>
      {Array.from({ length: 2 }, (_, i) => (
        <Skeleton key={i} className="h-80 w-full rounded-xl" />
      ))}
    </div>
  )
}
