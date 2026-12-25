import { Fragment, useState } from 'react'
import { cn } from 'cn'
import { ChevronDown, ClipboardList } from 'lucide-react'
import { Link } from 'react-router-dom'

import { TableBodyState } from '@/components/data-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/i18n'
import type { AccountingWorkRow } from '@/services/accounting'

import { patientPath } from '../paths'
import { formatDateKey } from '../patients/format'
import { formatPrice } from '../settings/price'
import { workTitle } from '../works/workItems'

const COLUMNS = 5

/** Each work paid in the period: its total and what was paid in the period; opens its details. */
export function PeriodTable({
  rows,
  isLoading,
  label,
}: {
  rows: AccountingWorkRow[] | undefined
  isLoading: boolean
  /** The table's accessible name (default: the period's works). */
  label?: string
}) {
  const { t, intl } = useI18n()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const money = (n: number) => formatPrice(n, intl)
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <Table aria-label={label ?? t('accounting.table.label')} aria-busy={isLoading}>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <span className="sr-only">{t('common.open')}</span>
          </TableHead>
          <TableHead>{t('accounting.table.work')}</TableHead>
          <TableHead>{t('accounting.table.patient')}</TableHead>
          <TableHead className="text-end">{t('accounting.table.total')}</TableHead>
          <TableHead className="text-end">{t('accounting.table.paidInPeriod')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBodyState
        rows={rows}
        isLoading={isLoading}
        columns={COLUMNS}
        skeletonRows={5}
        emptyIcon={ClipboardList}
        emptyText={t('accounting.table.empty')}
      >
        {(items) =>
          items.map((row) => {
            const name = workTitle(row.work)
            const isOpen = open.has(row.work.id)
            const detailsId = `work-details-${row.work.id}`
            return (
              <Fragment key={row.work.id}>
                <TableRow data-work={row.work.id}>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-expanded={isOpen}
                      aria-controls={detailsId}
                      aria-label={t(
                        isOpen ? 'accounting.table.hideDetails' : 'accounting.table.showDetails',
                        { name },
                      )}
                      onClick={() => toggle(row.work.id)}
                    >
                      <ChevronDown
                        className={cn(
                          'transition-transform',
                          !isOpen && '-rotate-90 rtl:rotate-90',
                        )}
                        aria-hidden
                      />
                    </Button>
                  </TableCell>
                  <TableCell className="max-w-64">
                    <span className="block truncate font-medium" title={name}>
                      {name}
                    </span>
                    <span className="text-xs text-muted-foreground">{row.work.doctor.name}</span>
                  </TableCell>
                  <TableCell className="max-w-56">
                    <Link
                      to={patientPath(row.work.patientId)}
                      className="block truncate hover:underline"
                    >
                      {row.work.patient.fullName}
                    </Link>
                    {row.work.patient.fileNumber ? (
                      <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
                        {row.work.patient.fileNumber}
                      </bdi>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{money(row.work.total)}</TableCell>
                  <TableCell
                    className={cn(
                      'text-end font-medium tabular-nums',
                      row.net < 0 && 'text-action-info',
                    )}
                  >
                    {money(row.net)}
                  </TableCell>
                </TableRow>
                {isOpen ? (
                  <TableRow id={detailsId} className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={COLUMNS} className="whitespace-normal">
                      <WorkDetails row={row} />
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            )
          })
        }
      </TableBodyState>
    </Table>
  )
}

/** Inside an opened row: the work's items, and its payments/refunds in the period. */
function WorkDetails({ row }: { row: AccountingWorkRow }) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  return (
    <div className="grid gap-4 py-2 md:grid-cols-2">
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{t('accounting.table.items')}</h3>
        <ul className="flex flex-col divide-y rounded-lg border bg-card text-sm">
          {row.work.items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="font-medium">{item.workCategory.name}</span>
                <span className="ms-2 text-xs text-muted-foreground tabular-nums">
                  <bdi dir="ltr">
                    {item.quantity} × {money(item.price)}
                  </bdi>
                </span>
              </span>
              <span className="tabular-nums">{money(item.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t('accounting.table.payments')}
        </h3>
        <ul className="flex flex-col divide-y rounded-lg border bg-card text-sm">
          {row.payments.map((payment) => (
            <li key={payment.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="flex min-w-0 items-center gap-2">
                <span className="text-muted-foreground">{formatDateKey(payment.paidAt, intl)}</span>
                <Badge variant={payment.type === 'REFUND' ? 'outline' : 'secondary'}>
                  {payment.type === 'REFUND'
                    ? t('accounting.table.refund')
                    : t('accounting.table.payment')}
                </Badge>
                {payment.notes ? (
                  <span className="truncate text-xs text-muted-foreground" dir="auto">
                    {payment.notes}
                  </span>
                ) : null}
              </span>
              <span className={cn('tabular-nums', payment.type === 'REFUND' && 'text-action-info')}>
                {payment.type === 'REFUND' ? '−' : ''}
                {money(payment.amount)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
