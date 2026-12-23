import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ChevronLeft, ChevronRight, ClipboardList, Plus, Stethoscope } from 'lucide-react'
import { Link } from 'react-router-dom'

import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import type { Patient } from '@/services/patients'
import { listWorks } from '@/services/works'

import { CLINIC_PATHS } from '../paths'
import { formatTimestampDay } from '../patients/format'
import { formatPrice } from '../settings/price'
import { BALANCE_TONE } from './balance'
import { BalanceBadge } from './BalanceBadge'
import { WorkDialog, type WorkDialogState } from './WorkDialog'
import { workTitle } from './workItems'

const WORKS_PER_PAGE = 12

/** The works page narrowed to this patient, with this work open in the side sheet. */
const patientWorkPath = (patientId: string, workId: string) =>
  `${CLINIC_PATHS.works}?${new URLSearchParams({ patientId, work: workId }).toString()}`

/**
 * A patient's works as cards, coloured by balance; a card opens the work's details. Loads from
 * `patientId` alone, so it fetches alongside the patient; "New work" waits for the patient.
 */
export function PatientWorks({ patientId, patient }: { patientId: string; patient?: Patient }) {
  const { t, intl } = useI18n()
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<WorkDialogState>(null)

  const params = { page, limit: WORKS_PER_PAGE, patientId }
  const works = useQuery({
    queryKey: queryKeys.works.list(params),
    queryFn: ({ signal }) => listWorks(params, signal),
    placeholderData: keepPreviousData,
  })
  const result = works.data
  const pages = result ? Math.max(1, Math.ceil(result.meta.total / WORKS_PER_PAGE)) : 1

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>
          <h2>{t('patients.works')}</h2>
        </CardTitle>
        <Button
          variant="outline"
          disabled={!patient}
          onClick={() => patient && setDialog({ mode: 'create', patient: { ...patient } })}
        >
          <Plus aria-hidden />
          {t('works.newWork')}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <AsyncState
          error={works.isError && !result ? works.error : undefined}
          onRetry={() => void works.refetch()}
        >
          {!result ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-28 w-full" />
              ))}
            </div>
          ) : result.data.length === 0 ? (
            <p className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
              <ClipboardList className="size-6" aria-hidden />
              {t('patients.noWorks')}
            </p>
          ) : (
            <ul
              aria-label={t('patients.worksList')}
              aria-busy={works.isFetching}
              className={cn(
                'grid gap-3 sm:grid-cols-2 xl:grid-cols-3',
                works.isFetching && 'opacity-60 transition-opacity',
              )}
            >
              {result.data.map((work) => {
                const date = formatTimestampDay(work.createdAt, intl)
                return (
                  <li key={work.id}>
                    <Link
                      to={patientWorkPath(patientId, work.id)}
                      aria-label={`${workTitle(work)}, ${t('works.openWork', { date })}`}
                      data-balance={work.balance}
                      className={cn(
                        'flex h-full flex-col gap-2 rounded-xl border bg-card p-4 text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring',
                        BALANCE_TONE[work.balance].card,
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium">{workTitle(work)}</span>
                        <BalanceBadge work={work} />
                      </div>
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Stethoscope className="size-3" aria-hidden />
                        {work.doctor.name} · {date}
                      </span>
                      <span className="mt-auto flex justify-between gap-2 tabular-nums">
                        <span>
                          {t('works.total')}: {formatPrice(work.total, intl)}
                        </span>
                        <span className="text-muted-foreground">
                          {t('works.paid')}: {formatPrice(work.paid, intl)}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
          {result && pages > 1 ? (
            <div className="flex items-center justify-end gap-2 text-sm">
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={t('dataTable.previousPage')}
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft aria-hidden className="rtl:-scale-x-100" />
              </Button>
              <span className="tabular-nums">{t('dataTable.page', { page: String(page) })}</span>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={t('dataTable.nextPage')}
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight aria-hidden className="rtl:-scale-x-100" />
              </Button>
            </div>
          ) : null}
        </AsyncState>
      </CardContent>
      <WorkDialog state={dialog} onClose={() => setDialog(null)} />
    </Card>
  )
}
