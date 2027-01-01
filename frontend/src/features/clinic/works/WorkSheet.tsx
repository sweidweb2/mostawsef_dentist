import { useState } from 'react'
import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react'

import { AsyncState } from '@/components/feedback'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { deletePayment, listPayments, type Payment, type Work } from '@/services/works'

import { formatDateKey } from '../patients/format'
import { formatPrice } from '../settings/price'
import { itemColors } from '../teeth/toothColors'
import { teethList } from '../teeth/toothNames'
import { ItemTeethButton } from '../teeth/WorkTeeth'
import { BALANCE_TONE } from './balance'
import { PaymentForm } from './PaymentForm'
import { useWorkCache } from './useWorkCache'

const PAYMENTS_PER_PAGE = 20

/** One page of a work's payments. */
const paymentsQuery = (workId: string, page: number) => {
  const params = { page, limit: PAYMENTS_PER_PAGE }
  return queryOptions({
    queryKey: queryKeys.works.payments(workId, params),
    queryFn: ({ signal }) => listPayments(workId, params, signal),
    // Fresh for a moment, so the list mounting right after the prefetch reuses it instead of
    // reloading. Payment writes invalidate it (useWorkCache), which always reloads.
    staleTime: 10_000,
  })
}

/** The record's works: each with its quantity, unit price and amount. */
export function ItemsList({ work }: { work: Work }) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  const colors = itemColors(work)
  return (
    <ul
      aria-label={t('works.items.label')}
      className="flex flex-col divide-y rounded-lg border text-sm"
    >
      {work.items.map((item) => (
        <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
          <span className="min-w-0">
            <span className="font-medium">{item.workCategory.name}</span>
            <span className="ms-2 text-xs text-muted-foreground tabular-nums">
              <bdi dir="ltr">
                {item.quantity} × {money(item.price)}
              </bdi>
            </span>
            {item.teeth.length > 0 ? (
              <span className="block text-xs text-muted-foreground">
                {t('teeth.teethLabel')}:{' '}
                <bdi dir="ltr" className="tabular-nums">
                  {teethList(item.teeth)}
                </bdi>
              </span>
            ) : null}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {item.teeth.length > 0 ? (
              <ItemTeethButton item={item} color={colors.get(item.id)} />
            ) : null}
            <span className="font-medium tabular-nums">{money(item.amount)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

export function MoneySummary({ work }: { work: Work }) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  const tone = BALANCE_TONE[work.balance]
  const isRefund = work.balance === 'refund'

  return (
    <dl className="grid grid-cols-3 gap-2 text-center">
      <div className="rounded-lg border p-2">
        <dt className="text-xs text-muted-foreground">{t('works.total')}</dt>
        <dd className="font-semibold tabular-nums">{money(work.total)}</dd>
      </div>
      <div className="rounded-lg border p-2">
        <dt className="text-xs text-muted-foreground">{t('works.paid')}</dt>
        <dd className="font-semibold tabular-nums">{money(work.paid)}</dd>
      </div>
      {/* Only the amount is coloured; the box stays plain like the other two. */}
      <div className="rounded-lg border p-2">
        <dt className={cn('text-xs text-muted-foreground', tone.text)}>
          {isRefund ? t('works.refundDue') : t('works.leftToPay')}
        </dt>
        <dd className={cn('font-semibold tabular-nums', tone.text)}>
          {money(Math.abs(work.remaining))}
        </dd>
      </div>
    </dl>
  )
}

export function PaymentStatus({ work }: { work: Work }) {
  const { t, intl } = useI18n()
  if (work.balance === 'settled') {
    return (
      <p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
        {t('works.payments.fullyPaid')}
      </p>
    )
  }
  if (work.balance === 'refund') {
    return (
      <p role="status" className={cn('rounded-lg border p-3 text-sm', BALANCE_TONE.refund.card)}>
        {t('works.payments.refundHint', { amount: formatPrice(-work.remaining, intl) })}
      </p>
    )
  }
  return null
}

export function PaymentsList({ work }: { work: Work }) {
  const { t } = useI18n()
  const [page, setPage] = useState(1)
  const payments = useQuery({
    ...paymentsQuery(work.id, page),
    placeholderData: keepPreviousData,
  })
  const [editingId, setEditingId] = useState<string | null>(null)
  const result = payments.data
  const pages = result ? Math.max(1, Math.ceil(result.meta.total / PAYMENTS_PER_PAGE)) : 1

  return (
    <AsyncState
      error={payments.isError && !result ? payments.error : undefined}
      onRetry={() => void payments.refetch()}
    >
      {!result ? (
        <Skeleton className="h-24 w-full" />
      ) : result.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('works.payments.none')}</p>
      ) : (
        <ul
          aria-label={t('works.payments.list')}
          aria-busy={payments.isFetching}
          className={cn(
            'flex flex-col divide-y rounded-lg border',
            payments.isFetching && 'opacity-60',
          )}
        >
          {result.data.map((payment) => (
            <li key={payment.id} className="p-3">
              {editingId === payment.id ? (
                <PaymentForm
                  work={work}
                  payment={payment}
                  onDone={() => setEditingId(null)}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <PaymentRow work={work} payment={payment} onEdit={() => setEditingId(payment.id)} />
              )}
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
  )
}

function PaymentRow({
  work,
  payment,
  onEdit,
}: {
  work: Work
  payment: Payment
  onEdit: () => void
}) {
  const { t, intl, toastError } = useI18n()
  const syncCache = useWorkCache()
  const [confirm, setConfirm] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const date = formatDateKey(payment.paidAt, intl)

  async function remove() {
    setIsBusy(true)
    try {
      const result = await deletePayment(work.id, payment.id)
      syncCache(result.work)
    } catch (error) {
      toastError(error, 'works.payments.toast.deleteFailed')
      setIsBusy(false)
      setConfirm(false)
    }
  }

  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        {payment.type === 'REFUND' ? (
          <p className="flex flex-wrap items-center gap-2">
            {/* A refund is money going back: shown as a negative, in the refund colour. */}
            <span className={cn('font-semibold tabular-nums', BALANCE_TONE.refund.text)}>
              <bdi dir="ltr">−{formatPrice(payment.amount, 'en-US')}</bdi>
            </span>
            <Badge variant="outline" className={BALANCE_TONE.refund.badge}>
              {t('works.payments.refundBadge')}
            </Badge>
          </p>
        ) : (
          <p className="font-semibold tabular-nums">{formatPrice(payment.amount, intl)}</p>
        )}
        <p className="text-xs text-muted-foreground">{date}</p>
        {payment.notes ? (
          <p dir="auto" className="mt-1 text-sm break-words text-muted-foreground">
            {payment.notes}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {confirm ? (
          <>
            <Button variant="destructive" size="sm" disabled={isBusy} onClick={() => void remove()}>
              <Trash2 aria-hidden />
              {t('common.confirmDelete')}
            </Button>
            <Button variant="ghost" size="sm" disabled={isBusy} onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('works.payments.editLabel', { date })}
              onClick={onEdit}
            >
              <Pencil aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('works.payments.deleteLabel', { date })}
              onClick={() => setConfirm(true)}
            >
              <Trash2 aria-hidden />
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
