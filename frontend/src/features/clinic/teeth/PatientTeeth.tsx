import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { toDateKey } from '@shared/appointment-status'
import { type ChartType, chartTypeForAge, fitsChart, type ToothTreatments } from '@shared/teeth'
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

import { patientWorkPath } from '../paths'
import { formatDateKey } from '../patients/format'
import { ToothChart } from './ToothChart'
import { toothName } from './toothNames'

const HISTORY_PER_PAGE = 10

/** Card width (px): kept inside the window when placed next to a tooth. */
const CARD_WIDTH = 256

/**
 * The patient's teeth: treated ones coloured. Pointing at a treated tooth (hover, a tap, or
 * keyboard focus) shows a card with its latest treatments; clicking it lists all of them below.
 * The chart follows the patient's age, widened to MIXED when treated teeth don't fit it.
 */
export function PatientTeeth({ patientId, patient }: { patientId: string; patient?: Patient }) {
  const { t } = useI18n()
  const [tooth, setTooth] = useState<string | null>(null)
  const [peek, setPeek] = useState<{ code: string; anchor: DOMRect } | null>(null)
  // A card placed on screen goes away when the page moves under it.
  useEffect(() => {
    if (!peek) return
    const hide = () => setPeek(null)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [peek])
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
            onToothPeek={setPeek}
            label={t('teeth.patientTitle')}
          />
          {peek && teeth.data?.treatments[peek.code] ? (
            <TreatmentsCard
              code={peek.code}
              anchor={peek.anchor}
              treatments={teeth.data.treatments[peek.code]!}
            />
          ) : null}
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

/** A treated tooth's latest treatments, next to it (what the tooltip shows). */
function TreatmentsCard({
  code,
  anchor,
  treatments,
}: {
  code: string
  anchor: DOMRect
  treatments: ToothTreatments
}) {
  const { t, intl } = useI18n()
  const center = anchor.left + anchor.width / 2
  const left = Math.min(Math.max(center - CARD_WIDTH / 2, 8), window.innerWidth - CARD_WIDTH - 8)
  const more = treatments.total - treatments.latest.length
  return createPortal(
    <div
      role="tooltip"
      data-testid="tooth-treatments"
      className="pointer-events-none fixed z-50 flex flex-col gap-1.5 rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-md"
      style={{ top: anchor.bottom + 6, left, width: CARD_WIDTH }}
    >
      <p className="font-medium">
        <bdi dir="ltr">{code}</bdi> · {toothName(code, t)}
      </p>
      <ul className="flex flex-col gap-1">
        {treatments.latest.map((entry) => (
          <li key={entry.workItemId} className="flex flex-col">
            <span dir="auto">{entry.workCategory.name}</span>
            <span className="text-xs text-muted-foreground">
              {formatDateKey(entry.addedOn, intl)} · {entry.doctor.name}
            </span>
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <p className="text-xs text-muted-foreground">
          {t('teeth.treatmentsMore', { count: String(more) })}
        </p>
      ) : null}
    </div>,
    document.body,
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
                  to={patientWorkPath(patientId, entry.workId)}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-muted/50"
                >
                  <span className="font-medium">{entry.workCategory.name}</span>
                  <span className="text-muted-foreground">
                    {entry.doctor.name} · {formatDateKey(entry.addedOn, intl)}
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
