import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'

import { AsyncState } from '@/components/feedback'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { getSettlement, type SettlementDetails } from '@/services/accounting'

import { formatDateKey } from '../patients/format'
import { formatPrice } from '../settings/price'
import { percentText } from './percent'
import { PeriodTable } from './PeriodTable'

/**
 * A saved settlement, read-only: its numbers and split, and the works and payments exactly as
 * they were when it was saved (the snapshot — never today's data).
 */
export function SettlementDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, intl } = useI18n()
  const settlement = useQuery({
    queryKey: queryKeys.accounting.settlement(id ?? ''),
    queryFn: ({ signal }) => getSettlement(id!, signal),
    enabled: id !== null,
  })
  const data = settlement.data

  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t('accounting.settlement.snapshot.title')}</DialogTitle>
          <DialogDescription>
            {data
              ? t('accounting.settlement.snapshot.description', {
                  doctor: data.snapshot.doctor.name,
                  day: formatDateKey(data.day, intl),
                })
              : null}
          </DialogDescription>
        </DialogHeader>
        <AsyncState
          isLoading={false}
          error={settlement.error ?? undefined}
          onRetry={() => void settlement.refetch()}
        >
          {data ? <SnapshotBody settlement={data} /> : <Skeleton className="h-64 w-full" />}
        </AsyncState>
      </DialogContent>
    </Dialog>
  )
}

function SnapshotBody({ settlement }: { settlement: SettlementDetails }) {
  const { t, intl, formatDate } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  const when = (iso: string) =>
    formatDate(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' })
  const figures = [
    { key: 'total', label: t('accounting.settlement.total'), value: money(settlement.total) },
    { key: 'lab', label: t('accounting.settlement.lab'), value: money(settlement.lab) },
    {
      key: 'remaining',
      label: t('accounting.settlement.remaining'),
      value: money(settlement.remaining),
    },
    {
      key: 'doctor',
      label: `${t('accounting.settlement.doctor')} · ${percentText(settlement.doctorPercent)}%`,
      value: money(settlement.doctorAmount),
    },
    {
      key: 'center',
      label: `${t('accounting.settlement.center')} · ${percentText(settlement.centerPercent)}%`,
      value: money(settlement.centerAmount),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>{t('accounting.settlement.savedAt', { date: when(settlement.createdAt) })}</span>
        {settlement.voidedAt ? (
          <Badge variant="outline">
            {t('accounting.settlement.snapshot.voidedOn', { date: when(settlement.voidedAt) })}
          </Badge>
        ) : (
          <Badge variant="secondary">{t('accounting.settlement.active')}</Badge>
        )}
        {settlement.isChanged ? (
          <Badge variant="destructive">{t('accounting.settlement.changed')}</Badge>
        ) : null}
      </div>
      {settlement.voidReason ? (
        <p className="text-sm" dir="auto">
          {t('accounting.settlement.voidReasonLabel', { reason: settlement.voidReason })}
        </p>
      ) : null}
      {settlement.isChanged ? (
        <Alert>
          <TriangleAlert aria-hidden />
          <AlertTitle>{t('accounting.settlement.changed')}</AlertTitle>
          <AlertDescription>{t('accounting.settlement.changedHint')}</AlertDescription>
        </Alert>
      ) : null}

      <dl className="grid grid-cols-2 gap-3 rounded-lg border p-3 sm:grid-cols-5">
        {figures.map((f) => (
          <div key={f.key} data-figure={f.key}>
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{f.value}</dd>
          </div>
        ))}
      </dl>

      <PeriodTable
        rows={settlement.snapshot.rows}
        isLoading={false}
        label={t('accounting.settlement.snapshot.works')}
      />
    </div>
  )
}
