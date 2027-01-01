import { HandCoins, Stethoscope } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import type { Work } from '@/services/works'

import { SidePanelBody, SidePanelHeader, SidePanelSection } from '../components/SidePanel'
import { formatTimestampDay } from '../patients/format'
import { formatPrice } from '../settings/price'
import { PaymentForm } from '../works/PaymentForm'
import { workTitle } from '../works/workItems'

type AppointmentPaymentsProps = {
  /** The patient's works with money left to pay (any doctor), oldest first as the API lists. */
  works: Work[]
  /** More owing works than `works` holds (counted only). */
  more: number
  isLoading: boolean
  /** Its section is the one the panel shows. */
  active: boolean
  /** The section's id (the section nav points at it). */
  panelId: string
  /** Opens the payment step for this work. */
  onRecord: (work: Work) => void
}

/**
 * Payments of the appointment's patient, a section of its side panel: every work with money left
 * to pay, each opening a payment step (`AppointmentPaymentStep`). A work paid in full drops out as
 * the lists reload; with nothing left, the section's icon locks.
 */
export function AppointmentPayments({
  works,
  more,
  isLoading,
  active,
  panelId,
  onRecord,
}: AppointmentPaymentsProps) {
  const { t, intl, formatNumber } = useI18n()
  const left = works.reduce((sum, w) => sum + Math.round(w.remaining * 100), 0) / 100

  return (
    <SidePanelSection id={panelId} active={active} title={t('appointments.payments.title')}>
      {isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : works.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('appointments.payments.none')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t('appointments.payments.summary', {
              count: formatNumber(works.length + more),
              amount: formatPrice(left, intl),
            })}
          </p>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {works.map((work) => {
              const name = workTitle(work)
              return (
                <li key={work.id} data-work={work.id} className="px-3 py-2">
                  <div className="flex items-center gap-2 text-sm">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium" dir="auto">
                        {name}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Stethoscope aria-hidden className="size-3 shrink-0" />
                        {work.doctor.name} · {formatTimestampDay(work.createdAt, intl)}
                      </span>
                      <span className="text-xs tabular-nums">
                        {t('appointments.payments.left', {
                          amount: formatPrice(work.remaining, intl),
                          total: formatPrice(work.total, intl),
                        })}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      aria-label={t('appointments.payments.recordFor', { name })}
                      onClick={() => onRecord(work)}
                    >
                      <HandCoins aria-hidden />
                      {t('appointments.payments.record')}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
          {more > 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('appointments.payments.more', { count: formatNumber(more) })}
            </p>
          ) : null}
        </>
      )}
    </SidePanelSection>
  )
}

type AppointmentPaymentStepProps = {
  work: Work
  /** Back to the appointment (Cancel, back, or once the payment is saved). */
  onBack: () => void
  /** Closes the whole side panel. */
  onClose: () => void
}

/** A step of the side panel: one payment for one work (its own form, not inside the appointment's). */
export function AppointmentPaymentStep({ work, onBack, onClose }: AppointmentPaymentStepProps) {
  const { t, intl } = useI18n()
  const name = workTitle(work)
  return (
    <section
      aria-label={t('appointments.payments.record')}
      className="flex min-h-0 flex-1 flex-col"
    >
      <SidePanelHeader
        title={t('appointments.payments.record')}
        description={t('appointments.payments.stepDescription', {
          name,
          amount: formatPrice(work.remaining, intl),
        })}
        onBack={onBack}
        onClose={onClose}
      />
      <SidePanelBody>
        <PaymentForm work={work} onDone={onBack} onCancel={onBack} />
      </SidePanelBody>
    </section>
  )
}
