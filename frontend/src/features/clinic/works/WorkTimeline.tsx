import type { AppointmentStatus } from '@shared/appointment-status'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import {
  CalendarCheck,
  CircleCheck,
  CircleDot,
  ClipboardPlus,
  HandCoins,
  type LucideIcon,
  Undo2,
  Wallet,
} from 'lucide-react'

import { AsyncState } from '@/components/feedback'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import {
  getWorkTimeline,
  type Work,
  type WorkTimelineDay,
  type WorkTimelineEvent,
} from '@/services/works'

import { toDateKey } from '../appointments/status'
import { formatDateKey } from '../patients/format'
import { formatPrice } from '../settings/price'
import { teethList } from '../teeth/toothNames'
import { BALANCE_TONE } from './balance'

/** Status colours as theme tokens (the calendar's meaning: done green, to come blue…). */
const STATUS_TONE: Record<AppointmentStatus, string> = {
  COMPLETED: 'border-action-success/40 bg-action-success/15 text-action-success',
  PENDING: 'border-action-info/40 bg-action-info/15 text-action-info',
  MISSED: 'border-action-error/40 bg-action-error/15 text-action-error',
  CANCELLED: 'border-border bg-muted text-muted-foreground',
}

/** The day's node icon: what matters most that day (opened, then a visit, then money). */
function dayIcon(day: WorkTimelineDay): LucideIcon {
  const kinds = new Set(day.events.map((event) => event.kind))
  if (kinds.has('opened')) return ClipboardPlus
  if (kinds.has('visit')) return CalendarCheck
  return Wallet
}

/**
 * A work's story as a vertical pipeline, newest first: the upcoming appointments (latest on top),
 * a "now" node with where the money stands, then the days that happened, newest to oldest — one
 * node per day (payments and refunds, the appointments it was done in, the day it was opened),
 * each with the money paid by the end of that day. The API answers oldest first; the order is
 * turned here, for display only.
 */
export function WorkTimeline({ work }: { work: Work }) {
  const { t } = useI18n()
  const timeline = useQuery({
    queryKey: queryKeys.works.timeline(work.id),
    queryFn: ({ signal }) => getWorkTimeline(work.id, signal),
  })
  const today = toDateKey(new Date())
  // Newest first, inside each day too (what happened last that day on top).
  const days = [...(timeline.data?.days ?? [])]
    .reverse()
    .map((day) => ({ ...day, events: [...day.events].reverse() }))
  const upcoming = days.filter((day) => day.date > today)
  const past = days.filter((day) => day.date <= today)

  return (
    <section aria-labelledby="work-timeline" className="flex flex-col gap-3">
      <div>
        <h3 id="work-timeline" className="font-medium">
          {t('workPanel.timeline.title')}
        </h3>
        <p className="text-sm text-muted-foreground">{t('workPanel.timeline.description')}</p>
      </div>
      <AsyncState
        isLoading={timeline.isPending}
        error={timeline.isFetching ? undefined : (timeline.error ?? undefined)}
        onRetry={() => void timeline.refetch()}
        loadingFallback={<TimelineSkeleton />}
      >
        <ol
          aria-label={t('workPanel.timeline.label')}
          aria-busy={timeline.isFetching}
          className="flex flex-col"
        >
          {upcoming.map((day) => (
            <DayNode key={day.date} day={day} work={work} isUpcoming />
          ))}
          <NowNode work={work} isLast={past.length === 0} />
          {past.map((day, i) => (
            <DayNode
              key={day.date}
              day={day}
              work={work}
              isToday={day.date === today}
              isLast={i === past.length - 1}
            />
          ))}
        </ol>
      </AsyncState>
    </section>
  )
}

/** The rail: a node on a vertical line that runs down to the next node. */
function Rail({
  icon: Icon,
  isLast,
  isDashed,
  className,
}: {
  icon: LucideIcon
  isLast?: boolean
  isDashed?: boolean
  className?: string
}) {
  return (
    <>
      {isLast ? null : (
        <span
          aria-hidden
          className={cn(
            'absolute start-[15px] top-8 -bottom-1 border-s-2',
            isDashed ? 'border-dashed border-border' : 'border-border',
          )}
        />
      )}
      <span
        aria-hidden
        className={cn(
          'absolute start-0 top-0 flex size-8 items-center justify-center rounded-full border bg-card',
          className,
        )}
      >
        <Icon className="size-4" />
      </span>
    </>
  )
}

function DayNode({
  day,
  work,
  isToday,
  isUpcoming,
  isLast,
}: {
  day: WorkTimelineDay
  work: Work
  isToday?: boolean
  isUpcoming?: boolean
  isLast?: boolean
}) {
  const { t, intl } = useI18n()
  const hasMoney = day.events.some((event) => event.kind === 'payment')

  return (
    <li className="relative flex flex-col gap-2 pb-5 ps-11" data-date={day.date}>
      <Rail
        icon={dayIcon(day)}
        isLast={isLast}
        isDashed={isUpcoming}
        className={cn(
          day.events.some((event) => event.kind === 'opened') &&
            'border-primary bg-primary text-primary-foreground',
          isUpcoming && 'border-dashed text-muted-foreground',
        )}
      />
      <p className="flex min-h-8 flex-wrap items-center gap-2">
        <time dateTime={day.date} className="text-sm font-medium">
          {formatDateKey(day.date, intl)}
        </time>
        {isToday ? <Badge variant="secondary">{t('workPanel.timeline.today')}</Badge> : null}
        {isUpcoming ? <Badge variant="outline">{t('workPanel.timeline.upcoming')}</Badge> : null}
      </p>
      <ul className="flex flex-col gap-2">
        {day.events.map((event) => (
          <li key={eventKey(event)}>
            <EventCard event={event} work={work} />
          </li>
        ))}
      </ul>
      {hasMoney ? <PaidProgress paid={day.paidToDate} total={work.total} /> : null}
    </li>
  )
}

const eventKey = (event: WorkTimelineEvent) =>
  event.kind === 'opened'
    ? 'opened'
    : event.kind === 'visit'
      ? `visit-${event.appointment.id}`
      : `payment-${event.payment.id}`

function EventCard({ event, work }: { event: WorkTimelineEvent; work: Work }) {
  const { t, intl } = useI18n()
  const card = 'flex flex-col gap-1.5 rounded-lg border bg-card p-3 text-sm'

  if (event.kind === 'opened') {
    return (
      <div className={card} data-event="opened">
        <p className="flex items-center gap-2 font-medium">
          <ClipboardPlus className="size-4 text-muted-foreground" aria-hidden />
          {t('workPanel.timeline.opened')}
        </p>
        <p className="text-xs text-muted-foreground">
          {t('workPanel.timeline.openedBy', {
            doctor: work.doctor.name,
            total: formatPrice(work.total, intl),
          })}
        </p>
        <ul aria-label={t('workPanel.items')} className="flex flex-wrap gap-1.5">
          {work.items.map((item) => (
            <li key={item.id}>
              <Badge variant="outline" className="h-auto py-0.5 whitespace-normal">
                {item.workCategory.name}
                {item.quantity > 1 ? (
                  <>
                    {' '}
                    <bdi dir="ltr">×{item.quantity}</bdi>
                  </>
                ) : null}
                {item.teeth.length > 0 ? (
                  <bdi dir="ltr" className="text-muted-foreground tabular-nums">
                    {' '}
                    · {teethList(item.teeth)}
                  </bdi>
                ) : null}
              </Badge>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  if (event.kind === 'visit') {
    const { appointment } = event
    return (
      <div className={card} data-event="visit">
        <p className="flex flex-wrap items-center gap-2">
          <CalendarCheck className="size-4 text-muted-foreground" aria-hidden />
          <span className="font-medium">{t('workPanel.timeline.appointment')}</span>
          <Badge variant="outline" className={STATUS_TONE[appointment.status]}>
            {t(`appointmentStatus.${appointment.status}`)}
          </Badge>
        </p>
        <p className="text-xs text-muted-foreground">
          <bdi dir="ltr" className="tabular-nums">
            {appointment.startTime}–{appointment.endTime}
          </bdi>{' '}
          · {appointment.doctor.name}
        </p>
        {appointment.notes ? (
          <p dir="auto" className="break-words text-muted-foreground">
            {appointment.notes}
          </p>
        ) : null}
      </div>
    )
  }

  const { payment } = event
  const isRefund = payment.type === 'REFUND'
  return (
    <div className={cn(card, isRefund && BALANCE_TONE.refund.card)} data-event={payment.type}>
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium">
          {isRefund ? (
            <Undo2 className={cn('size-4', BALANCE_TONE.refund.text)} aria-hidden />
          ) : (
            <HandCoins className="size-4 text-action-success" aria-hidden />
          )}
          {isRefund ? t('workPanel.timeline.refund') : t('workPanel.timeline.payment')}
        </span>
        <span
          className={cn(
            'font-semibold tabular-nums',
            isRefund ? BALANCE_TONE.refund.text : 'text-action-success',
          )}
        >
          <bdi dir="ltr">
            {isRefund ? '−' : '+'}
            {formatPrice(payment.amount, intl)}
          </bdi>
        </span>
      </p>
      {payment.notes ? (
        <p dir="auto" className="break-words text-muted-foreground">
          {payment.notes}
        </p>
      ) : null}
    </div>
  )
}

/** How much of the total was paid by the end of the day, as text and a thin bar. */
function PaidProgress({ paid, total }: { paid: number; total: number }) {
  const { t, intl } = useI18n()
  const percent = total > 0 ? Math.min(100, Math.max(0, (paid / total) * 100)) : 100
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <span className="tabular-nums">
        {t('workPanel.timeline.paidToDate', {
          paid: formatPrice(paid, intl),
          total: formatPrice(total, intl),
        })}
      </span>
      {/* Fills from the reading start: left in English, right in Arabic. */}
      <span aria-hidden className="h-1.5 w-full max-w-64 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-action-success"
          style={{ width: `${percent}%` }}
        />
      </span>
    </div>
  )
}

/** Where the money stands today, between what happened and what is to come. */
function NowNode({ work, isLast }: { work: Work; isLast: boolean }) {
  const { t, intl } = useI18n()
  const amount = formatPrice(Math.abs(work.remaining), intl)
  const tone = BALANCE_TONE[work.balance]
  const label =
    work.balance === 'settled'
      ? t('workPanel.timeline.settled')
      : work.balance === 'due'
        ? t('workPanel.timeline.due', { amount })
        : t('workPanel.timeline.refundDue', { amount })

  return (
    <li className="relative flex flex-col gap-2 pb-5 ps-11" data-now="">
      <Rail
        icon={work.balance === 'settled' ? CircleCheck : CircleDot}
        isLast={isLast}
        className={cn(
          work.balance === 'settled'
            ? 'border-action-success/40 bg-action-success-bg text-action-success'
            : tone.card,
          tone.text,
        )}
      />
      <p className="flex min-h-8 flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{t('workPanel.timeline.now')}</span>
        <Badge
          variant="outline"
          className={
            work.balance === 'settled'
              ? 'border-action-success/40 bg-action-success/15 text-action-success'
              : tone.badge
          }
        >
          {label}
        </Badge>
      </p>
      <PaidProgress paid={work.paid} total={work.total} />
    </li>
  )
}

function TimelineSkeleton() {
  const { t } = useI18n()
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('common.loading')}
      className="flex flex-col gap-4"
    >
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ))}
    </div>
  )
}
