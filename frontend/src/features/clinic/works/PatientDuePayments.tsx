import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, HandCoins, Stethoscope } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { listWorks, type Work } from '@/services/works'

import { patientWorkPath } from '../paths'
import { formatTimestampDay } from '../patients/format'
import { formatPrice } from '../settings/price'
import { PatientBalanceBadges } from './PatientBalanceBadges'
import { PaymentForm } from './PaymentForm'
import { workTitle } from './workItems'

/** More than a clinic ever has open for one patient; the rest are counted, in the Works tab. */
const LIMIT = 50

/**
 * Overview of a patient: their works with money left to pay, each with the same payment form as
 * the Works tab (capped at what is left; the server checks again). Hidden when nothing is owed.
 * A work paid in full drops out as the works lists reload after the payment.
 */
export function PatientDuePayments({ patientId }: { patientId: string }) {
  const { t, formatNumber } = useI18n()
  const params = { page: 1, limit: LIMIT, patientId, balance: 'due' as const }
  const works = useQuery({
    queryKey: queryKeys.works.list(params),
    queryFn: ({ signal }) => listWorks(params, signal),
  })
  // The work whose form is open: undefined = not chosen yet (a single work owing starts open),
  // null = all closed.
  const [openId, setOpenId] = useState<string | null | undefined>(undefined)

  const due = works.data?.data ?? []
  // Nothing owed (or still loading, or failed: the Works tab shows those states) → no section.
  if (due.length === 0) return null

  const shownId = openId === undefined ? (due.length === 1 ? due[0]!.id : null) : openId
  const left = due.reduce((sum, w) => sum + Math.round(w.remaining * 100), 0) / 100
  const more = (works.data?.meta.total ?? 0) - due.length

  return (
    // A plain card: on the patient page only the badge carries the "owes" colour.
    <Card role="region" aria-labelledby="due-payments-title" className="gap-4">
      <CardHeader className="flex flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <CardTitle>
          <h2 id="due-payments-title" className="flex items-center gap-2">
            <HandCoins aria-hidden className="size-4 text-muted-foreground" />
            {t('patients.duePayments.title')}
          </h2>
        </CardTitle>
        <PatientBalanceBadges balance={{ due: left, refund: 0 }} />
        <CardDescription className="basis-full">
          {t('patients.duePayments.summary', {
            count: formatNumber(due.length + Math.max(0, more)),
          })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {due.map((work) => (
            <DueWork
              key={work.id}
              work={work}
              patientId={patientId}
              isOpen={work.id === shownId}
              onToggle={(open) => setOpenId(open ? work.id : null)}
            />
          ))}
        </ul>
        {more > 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t('patients.duePayments.more', { count: formatNumber(more) })}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

function DueWork({
  work,
  patientId,
  isOpen,
  onToggle,
}: {
  work: Work
  patientId: string
  isOpen: boolean
  onToggle: (open: boolean) => void
}) {
  const { t, intl } = useI18n()
  const name = workTitle(work)
  const formId = `due-payment-${work.id}`
  return (
    <li data-work={work.id} className="flex flex-col gap-3 p-3">
      {/* Same layout for every row: the name takes the free width and wraps, the amount and
          actions keep their column at the end (stacked under the name only on narrow screens). */}
      <div className="flex flex-col gap-x-4 gap-y-2 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* <bdi> isolates the name's own direction without re-aligning the line to it. */}
          <span className="font-medium break-words">
            <bdi>{name}</bdi>
          </span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Stethoscope aria-hidden className="size-3 shrink-0" />
            {work.doctor.name} · {formatTimestampDay(work.createdAt, intl)}
          </span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="text-sm whitespace-nowrap tabular-nums">
            {t('patients.duePayments.left', {
              amount: formatPrice(work.remaining, intl),
              total: formatPrice(work.total, intl),
            })}
          </span>
          <Link
            to={patientWorkPath(patientId, work.id)}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
            aria-label={t('patients.duePayments.openWork', { name })}
          >
            <ArrowUpRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t('patients.duePayments.open')}
          </Link>
          <Button
            type="button"
            size="sm"
            variant={isOpen ? 'outline' : 'default'}
            aria-expanded={isOpen}
            aria-controls={formId}
            aria-label={t('patients.duePayments.recordFor', { name })}
            onClick={() => onToggle(!isOpen)}
          >
            <HandCoins aria-hidden />
            {t('patients.duePayments.record')}
          </Button>
        </div>
      </div>
      {isOpen ? (
        <div id={formId}>
          {/* Keyed by what is paid: a saved payment starts a fresh form with the new limit. */}
          <PaymentForm key={work.paid} work={work} onCancel={() => onToggle(false)} />
        </div>
      ) : null}
    </li>
  )
}
