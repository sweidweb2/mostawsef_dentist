import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ClipboardList } from 'lucide-react'

import { StatCard } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { Card, CardContent } from '@/components/ui/card'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { getDoctorWorkStats } from '@/services/doctors'

/** One stat card per work category the doctor did in the month: how many, in how many works. */
export function DoctorWorkStats({ doctorId, month }: { doctorId: string; month: string }) {
  const { t, formatNumber } = useI18n()
  const stats = useQuery({
    queryKey: queryKeys.works.doctorStats(doctorId, month),
    queryFn: ({ signal }) => getDoctorWorkStats(doctorId, month, signal),
    placeholderData: keepPreviousData,
  })
  const categories = stats.data?.data
  const total = categories?.reduce((sum, c) => sum + c.quantity, 0)

  return (
    <section aria-labelledby="doctor-works-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="space-y-0.5">
          <h2 id="doctor-works-title" className="font-medium">
            {t('analytics.works.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('analytics.works.description')}</p>
        </div>
        {total ? (
          <p className="text-sm font-medium tabular-nums">
            {t('analytics.works.total', { count: formatNumber(total) })}
          </p>
        ) : null}
      </div>

      {stats.isError ? (
        <AsyncState error={stats.error} onRetry={() => void stats.refetch()}>
          {null}
        </AsyncState>
      ) : categories && categories.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            <ClipboardList className="size-8 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">{t('analytics.works.empty')}</p>
          </CardContent>
        </Card>
      ) : (
        <ul
          aria-label={t('analytics.works.title')}
          aria-busy={stats.isFetching}
          className={cn(
            'grid grid-cols-1 gap-3 transition-opacity sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
            stats.isPlaceholderData && 'opacity-50',
          )}
        >
          {categories
            ? categories.map((category) => (
                <li key={category.workCategoryId}>
                  <StatCard
                    label={category.name}
                    value={formatNumber(category.quantity)}
                    hint={t('analytics.works.worksCount', { count: formatNumber(category.works) })}
                    icon={ClipboardList}
                  />
                </li>
              ))
            : Array.from({ length: 4 }, (_, i) => (
                <li key={i}>
                  <StatCard label="" value={undefined} icon={ClipboardList} />
                </li>
              ))}
        </ul>
      )}
    </section>
  )
}
