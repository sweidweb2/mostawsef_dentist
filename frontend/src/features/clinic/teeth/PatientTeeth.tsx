import { useState } from 'react'
import { toDateKey } from '@shared/appointment-status'
import { type ChartType, chartTypeForAge, fitsChart } from '@shared/teeth'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'

import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import type { Patient } from '@/services/patients'
import { getPatientTeeth, listToothHistory } from '@/services/works'

import { CLINIC_PATHS } from '../paths'
import { formatTimestampDay } from '../patients/format'
import { ToothChart } from './ToothChart'
import { toothName } from './toothNames'

const HISTORY_PER_PAGE = 10

const workPath = (patientId: string, workId: string) =>
  `${CLINIC_PATHS.works}?${new URLSearchParams({ patientId, work: workId }).toString()}`

/**
 * The patient's teeth: treated ones coloured; clicking a tooth lists what was done on it.
 * The chart follows the patient's age, widened to MIXED when treated teeth don't fit it.
 */
export function PatientTeeth({ patientId, patient }: { patientId: string; patient?: Patient }) {
  const { t } = useI18n()
  const [tooth, setTooth] = useState<string | null>(null)
  const teeth = useQuery({
    queryKey: queryKeys.works.patientTeeth(patientId),
    queryFn: ({ signal }) => getPatientTeeth(patientId, signal),
  })
  const treated = teeth.data?.teeth ?? []
  const byAge = chartTypeForAge(patient?.dateOfBirth, toDateKey(new Date()))
  const chartType: ChartType = treated.every((code) => fitsChart(code, byAge)) ? byAge : 'MIXED'

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t('teeth.patientTitle')}</h2>
        </CardTitle>
        <CardDescription>{t('teeth.patientDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <AsyncState
          isLoading={teeth.isPending}
          error={teeth.isError ? teeth.error : undefined}
          onRetry={() => void teeth.refetch()}
          loadingFallback={<Skeleton className="h-48 w-full" />}
        >
          <ToothChart
            chartType={chartType}
            value={treated}
            readOnly
            onToothClick={(code) => setTooth((current) => (current === code ? null : code))}
            activeTooth={tooth}
            label={t('teeth.patientTitle')}
          />
          {tooth ? (
            <ToothHistory patientId={patientId} tooth={tooth} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('teeth.historyHint')}</p>
          )}
        </AsyncState>
      </CardContent>
    </Card>
  )
}

function ToothHistory({ patientId, tooth }: { patientId: string; tooth: string }) {
  const { t, intl } = useI18n()
  const [page, setPage] = useState(1)
  const [shownTooth, setShownTooth] = useState(tooth)
  if (tooth !== shownTooth) {
    setShownTooth(tooth)
    setPage(1)
  }
  const params = { patientId, tooth, page, limit: HISTORY_PER_PAGE }
  const history = useQuery({
    queryKey: queryKeys.works.toothHistory(params),
    queryFn: ({ signal }) => listToothHistory(params, signal),
    placeholderData: keepPreviousData,
  })
  const result = history.data
  const pages = result ? Math.max(1, Math.ceil(result.meta.total / HISTORY_PER_PAGE)) : 1

  return (
    <section aria-labelledby="tooth-history" className="flex flex-col gap-2">
      <h3 id="tooth-history" className="font-medium">
        {t('teeth.historyTitle', { tooth, name: toothName(tooth, t) })}
      </h3>
      <AsyncState
        error={history.isError && !result ? history.error : undefined}
        onRetry={() => void history.refetch()}
      >
        {!result ? (
          <Skeleton className="h-16 w-full" />
        ) : result.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('teeth.historyEmpty')}</p>
        ) : (
          <ul
            aria-busy={history.isFetching}
            className="flex flex-col divide-y rounded-lg border text-sm"
          >
            {result.data.map((entry) => (
              <li key={entry.workItemId}>
                <Link
                  to={workPath(patientId, entry.workId)}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-muted/50"
                >
                  <span className="font-medium">{entry.workCategory.name}</span>
                  <span className="text-muted-foreground">
                    {entry.doctor.name} · {formatTimestampDay(entry.createdAt, intl)}
                  </span>
                </Link>
              </li>
            ))}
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
    </section>
  )
}
