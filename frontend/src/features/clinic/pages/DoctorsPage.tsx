import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ChevronLeft, ChevronRight, Phone, Settings, Stethoscope } from 'lucide-react'
import { Link } from 'react-router-dom'

import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { getDoctorsMonthStats } from '@/services/doctors'

import { DoctorStatsChart } from '../doctors/DoctorStatsChart'
import { daysInMonth, emptyCounts, formatMonth, shiftMonth, toMonthKey } from '../doctors/month'
import { useDoctors } from '../doctors/useDoctors'
import { CLINIC_PATHS } from '../paths'

/** Clinic · Doctors (public) — each doctor's appointments for a month. Managed in Settings. */
export function DoctorsPage() {
  const { t, intl } = useI18n()
  useDocumentTitle(t('doctors.title'))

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
  const zeros = useMemo(() => emptyCounts(daysInMonth(month)), [month])
  const isCurrentMonth = month === toMonthKey(new Date())

  return (
    <PageContainer>
      <PageHeader
        title={t('doctors.title')}
        description={t('doctors.description')}
        actions={
          <Link to={CLINIC_PATHS.settings} className={buttonVariants({ variant: 'outline' })}>
            <Settings aria-hidden />
            {t('doctors.manage')}
          </Link>
        }
      />

      <AsyncState isLoading={isLoading} error={error} onRetry={reload}>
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
            <ul
              aria-label={t('doctors.list')}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            >
              {doctors.map((doctor) => (
                <li key={doctor.id}>
                  <Card size="sm" className="h-full">
                    <CardContent className="min-w-0">
                      <p className="truncate font-medium">{doctor.name}</p>
                      {doctor.phone ? (
                        <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                          <Phone className="size-3" aria-hidden />
                          <bdi dir="ltr">{doctor.phone}</bdi>
                        </p>
                      ) : null}
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>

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
