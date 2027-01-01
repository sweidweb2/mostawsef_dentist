import { type FormEvent, useState } from 'react'
import { toDateKey } from '@shared/dates'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Eye, Save, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import {
  centerPercentOf,
  createSettlement,
  getAccountingSettings,
  getSettlements,
  type Settlement,
  settlementShares,
} from '@/services/accounting'
import type { DoctorOption } from '@/services/appointments'

import { formatPrice, parsePrice } from '../settings/price'
import { parsePercent, percentText } from './percent'
import { SettlementDialog } from './SettlementDialog'
import { VoidSettlementDialog } from './VoidSettlementDialog'

type SettlementPanelProps = {
  day: string
  doctor: DoctorOption
  /** The doctor's live net that day; undefined while loading. */
  net: number | undefined
}

/**
 * One doctor's day: the settle form (total locked to the day's net, lab, doctor / center split),
 * or the saved settlement with its snapshot, void and a "changed since settled" warning.
 */
export function SettlementPanel({ day, doctor, net }: SettlementPanelProps) {
  const { t } = useI18n()
  const params = { period: day, doctorId: doctor.id, page: 1, limit: 50 }
  const settlements = useQuery({
    queryKey: queryKeys.accounting.settlements(params),
    queryFn: ({ signal }) => getSettlements(params, signal),
  })
  const [viewing, setViewing] = useState<string | null>(null)
  const [voiding, setVoiding] = useState<Settlement | null>(null)

  const rows = settlements.data?.rows.data
  const active = rows?.find((row) => row.voidedAt === null)
  const voided = rows?.filter((row) => row.voidedAt !== null) ?? []

  return (
    <section aria-label={t('accounting.settlement.title')} className="mb-4 flex flex-col gap-3">
      {!rows || net === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : active ? (
        <SettledCard
          settlement={active}
          onView={() => setViewing(active.id)}
          onVoid={() => setVoiding(active)}
        />
      ) : (
        // Keyed by doctor/day so switching doctor starts a fresh form.
        <SettleForm key={`${doctor.id}|${day}`} day={day} doctor={doctor} net={net} />
      )}

      {voided.length > 0 ? (
        <details className="rounded-lg border bg-card px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-muted-foreground">
            {t('accounting.settlement.voidedHistory')} ({voided.length})
          </summary>
          <ul className="mt-2 flex flex-col divide-y">
            {voided.map((row) => (
              <VoidedRow key={row.id} settlement={row} onView={() => setViewing(row.id)} />
            ))}
          </ul>
        </details>
      ) : null}

      <SettlementDialog id={viewing} onClose={() => setViewing(null)} />
      <VoidSettlementDialog settlement={voiding} onClose={() => setVoiding(null)} />
    </section>
  )
}

function SettleForm({ day, doctor, net }: { day: string; doctor: DoctorOption; net: number }) {
  const { t, intl, toastError } = useI18n()
  const queryClient = useQueryClient()
  const settings = useQuery({
    queryKey: queryKeys.accounting.settings(),
    queryFn: ({ signal }) => getAccountingSettings(signal),
  })
  const [labText, setLabText] = useState('')
  // null = still the clinic's default from Settings. Editing one percent moves the other, so
  // they always make 100; an invalid one leaves the other as it was.
  const [split, setSplit] = useState<{ doctor: string; center: string } | null>(null)
  const money = (n: number) => formatPrice(n, intl)

  const defaultPercent = settings.data?.doctorPercent
  const shown =
    split ??
    (defaultPercent === undefined
      ? { doctor: '', center: '' }
      : {
          doctor: percentText(defaultPercent),
          center: percentText(centerPercentOf(defaultPercent)),
        })
  const typedDoctor = parsePercent(shown.doctor)
  const typedCenter = parsePercent(shown.center)
  const doctorPercent = typedDoctor !== null && typedCenter !== null ? typedDoctor : null
  const editPercent = (field: 'doctor' | 'center', text: string) => {
    const other = field === 'doctor' ? 'center' : 'doctor'
    const percent = parsePercent(text)
    setSplit({
      ...shown,
      [field]: text,
      [other]: percent === null ? shown[other] : percentText(centerPercentOf(percent)),
    } as { doctor: string; center: string })
  }
  const percentErrorOf = (text: string, percent: number | null) =>
    percent === null && (split !== null || text !== '')
      ? t('accounting.settlement.errors.percentInvalid')
      : undefined
  const doctorError = percentErrorOf(shown.doctor, typedDoctor)
  const centerError = percentErrorOf(shown.center, typedCenter)

  const today = toDateKey(new Date())
  const isFuture = day > today
  // More refunded than received: the split is negative (the doctor gives back their share), and
  // such a day has no lab.
  const isRefundDay = net < 0
  // Empty lab = no lab.
  const lab = isRefundDay ? 0 : labText.trim() === '' ? 0 : parsePrice(labText)
  const labError =
    lab === null
      ? t('accounting.settlement.errors.labInvalid')
      : lab > net && !isRefundDay
        ? t('accounting.settlement.errors.labTooHigh')
        : undefined
  const canSplit = lab !== null && !labError && doctorPercent !== null
  const shares = canSplit ? settlementShares(net, lab, doctorPercent) : null
  const nothingToSettle = net === 0 || isFuture

  const save = useMutation({
    mutationFn: () =>
      createSettlement({ day, doctorId: doctor.id, lab: lab!, doctorPercent: doctorPercent! }),
    onSuccess: () => {
      toast.success(t('accounting.settlement.toast.saved'))
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounting.all })
    },
    onError: (error) => toastError(error, 'accounting.settlement.toast.saveFailed'),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSplit || nothingToSettle) return
    save.mutate()
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{t('accounting.settlement.title')}</CardTitle>
        <CardDescription>{t('accounting.settlement.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {nothingToSettle ? (
          <p className="text-sm text-muted-foreground">
            {isFuture
              ? t('accounting.settlement.futureDay')
              : t('accounting.settlement.nothingToSettle')}
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            {isRefundDay ? (
              <Alert data-notice="refund-day">
                <TriangleAlert aria-hidden />
                <AlertTitle>{t('accounting.settlement.refundDayTitle')}</AlertTitle>
                <AlertDescription>{t('accounting.settlement.refundDayHint')}</AlertDescription>
              </Alert>
            ) : null}
            {day === today ? (
              <Alert data-notice="today-open">
                <TriangleAlert aria-hidden />
                <AlertTitle>{t('accounting.settlement.todayOpenTitle')}</AlertTitle>
                <AlertDescription>{t('accounting.settlement.todayOpenHint')}</AlertDescription>
              </Alert>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field>
                <FieldLabel htmlFor="settle-total">{t('accounting.settlement.total')}</FieldLabel>
                <Input
                  id="settle-total"
                  value={money(net)}
                  readOnly
                  aria-readonly
                  className="bg-muted/50 tabular-nums"
                />
              </Field>
              <Field data-invalid={Boolean(labError) || undefined}>
                <FieldLabel htmlFor="settle-lab">{t('accounting.settlement.lab')}</FieldLabel>
                <Input
                  id="settle-lab"
                  inputMode="decimal"
                  dir="ltr"
                  className="tabular-nums rtl:text-right"
                  placeholder={t('accounting.settlement.labPlaceholder')}
                  value={isRefundDay ? '' : labText}
                  onChange={(e) => setLabText(e.target.value)}
                  aria-invalid={Boolean(labError) || undefined}
                  disabled={isRefundDay}
                  autoFocus={!isRefundDay}
                />
                <FieldError>{labError}</FieldError>
              </Field>
              <Field data-invalid={Boolean(doctorError) || undefined}>
                <FieldLabel htmlFor="settle-doctor-percent">
                  {t('accounting.settlement.doctorPercent')}
                </FieldLabel>
                <Input
                  id="settle-doctor-percent"
                  inputMode="decimal"
                  dir="ltr"
                  className="tabular-nums rtl:text-right"
                  value={shown.doctor}
                  onChange={(e) => editPercent('doctor', e.target.value)}
                  aria-invalid={Boolean(doctorError) || undefined}
                />
                <FieldError>{doctorError}</FieldError>
              </Field>
              <Field data-invalid={Boolean(centerError) || undefined}>
                <FieldLabel htmlFor="settle-center-percent">
                  {t('accounting.settlement.centerPercent')}
                </FieldLabel>
                <Input
                  id="settle-center-percent"
                  inputMode="decimal"
                  dir="ltr"
                  className="tabular-nums rtl:text-right"
                  value={shown.center}
                  onChange={(e) => editPercent('center', e.target.value)}
                  aria-invalid={Boolean(centerError) || undefined}
                />
                <FieldError>{centerError}</FieldError>
              </Field>
            </div>

            <Split shares={shares} doctorPercent={doctorPercent} />

            <div className="flex justify-end">
              <Button type="submit" disabled={save.isPending || settings.isLoading}>
                <Save aria-hidden />
                {save.isPending
                  ? t('accounting.settlement.saving')
                  : t('accounting.settlement.save')}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}

/** Remaining · doctor · center, as live figures under the form (or of a saved settlement). */
function Split({
  shares,
  doctorPercent,
}: {
  shares: { remaining: number; doctorAmount: number; centerAmount: number } | null
  doctorPercent: number | null
}) {
  const { t, intl } = useI18n()
  const money = (n: number | undefined) => (n === undefined ? '—' : formatPrice(n, intl))
  const center = doctorPercent === null ? null : centerPercentOf(doctorPercent)
  const items = [
    { key: 'remaining', label: t('accounting.settlement.remaining'), value: shares?.remaining },
    {
      key: 'doctor',
      label: t('accounting.settlement.doctor'),
      value: shares?.doctorAmount,
      hint:
        doctorPercent === null
          ? undefined
          : t('accounting.settlement.percentOf', { percent: percentText(doctorPercent) }),
    },
    {
      key: 'center',
      label: t('accounting.settlement.center'),
      value: shares?.centerAmount,
      hint:
        center === null
          ? undefined
          : t('accounting.settlement.percentOf', { percent: percentText(center) }),
    },
  ]
  return (
    <dl className="grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-3">
      {items.map((item) => (
        <div key={item.key} data-share={item.key} className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="text-xl font-semibold tabular-nums">{money(item.value)}</dd>
          {item.hint ? <dd className="text-xs text-muted-foreground">{item.hint}</dd> : null}
        </div>
      ))}
    </dl>
  )
}

function SettledCard({
  settlement,
  onView,
  onVoid,
}: {
  settlement: Settlement
  onView: () => void
  onVoid: () => void
}) {
  const { t, intl, formatDate } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  const savedAt = formatDate(new Date(settlement.createdAt), {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  return (
    <Card size="sm" data-settlement={settlement.id}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {t('accounting.settlement.settledTitle')}
          {settlement.isChanged ? (
            <Badge variant="destructive">{t('accounting.settlement.changed')}</Badge>
          ) : null}
        </CardTitle>
        <CardDescription>{t('accounting.settlement.savedAt', { date: savedAt })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {settlement.isChanged ? (
          <Alert>
            <TriangleAlert aria-hidden />
            <AlertTitle>{t('accounting.settlement.changed')}</AlertTitle>
            <AlertDescription>{t('accounting.settlement.changedHint')}</AlertDescription>
          </Alert>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <dl className="grid grid-cols-2 gap-3 rounded-lg border p-3">
            <div>
              <dt className="text-xs text-muted-foreground">{t('accounting.settlement.total')}</dt>
              <dd className="text-xl font-semibold tabular-nums">{money(settlement.total)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('accounting.settlement.lab')}</dt>
              <dd className="text-xl font-semibold tabular-nums">{money(settlement.lab)}</dd>
            </div>
          </dl>
          <Split shares={settlement} doctorPercent={settlement.doctorPercent} />
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onView}>
            <Eye aria-hidden />
            {t('accounting.settlement.viewSnapshot')}
          </Button>
          <Button variant="destructive" onClick={onVoid}>
            <Ban aria-hidden />
            {t('accounting.settlement.void')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function VoidedRow({ settlement, onView }: { settlement: Settlement; onView: () => void }) {
  const { t, intl, formatDate } = useI18n()
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="flex min-w-0 flex-col">
        <span className="tabular-nums">
          {formatPrice(settlement.total, intl)} ·{' '}
          {t('accounting.settlement.snapshot.voidedOn', {
            date: formatDate(new Date(settlement.voidedAt!), {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          })}
        </span>
        {settlement.voidReason ? (
          <span className="text-xs text-muted-foreground" dir="auto">
            {t('accounting.settlement.voidReasonLabel', { reason: settlement.voidReason })}
          </span>
        ) : null}
      </span>
      <Button variant="ghost" size="sm" onClick={onView}>
        <Eye aria-hidden />
        {t('accounting.settlement.viewSnapshot')}
      </Button>
    </li>
  )
}
