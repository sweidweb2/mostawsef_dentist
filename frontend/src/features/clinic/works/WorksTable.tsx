import { cn } from 'cn'
import { ChevronRight, ClipboardList } from 'lucide-react'

import { TableBodyState } from '@/components/data-table'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/i18n'
import type { Work } from '@/services/works'

import { formatTimestampDay } from '../patients/format'
import { formatPrice } from '../settings/price'
import { BALANCE_TONE } from './balance'
import { BalanceBadge } from './BalanceBadge'
import { workTitle } from './workItems'

const COLUMNS = 8
const SKELETON_ROWS = 8

type WorksTableProps = {
  rows: Work[] | undefined
  isLoading: boolean
  /** Opens the work's sheet (row click, or Enter on the focused row). */
  onOpen: (work: Work) => void
}

/** Works with their money; rows still to pay are yellow, rows to refund are blue. */
export function WorksTable({ rows, isLoading, onOpen }: WorksTableProps) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)

  return (
    <Table aria-label={t('works.table')} aria-busy={isLoading}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('works.date')}</TableHead>
          <TableHead>{t('works.patient')}</TableHead>
          <TableHead>{t('works.category')}</TableHead>
          <TableHead>{t('works.doctor')}</TableHead>
          <TableHead className="text-end">{t('works.total')}</TableHead>
          <TableHead className="text-end">{t('works.paid')}</TableHead>
          <TableHead>{t('works.remaining')}</TableHead>
          <TableHead className="w-8">
            <span className="sr-only">{t('common.open')}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBodyState
        rows={rows}
        isLoading={isLoading}
        columns={COLUMNS}
        skeletonRows={SKELETON_ROWS}
        emptyIcon={ClipboardList}
        emptyText={t('works.noMatch')}
      >
        {(items) =>
          items.map((work) => {
            const date = formatTimestampDay(work.createdAt, intl)
            return (
              <TableRow
                key={work.id}
                data-balance={work.balance}
                tabIndex={0}
                aria-label={t('works.openWork', { date })}
                className={cn('cursor-pointer', BALANCE_TONE[work.balance].row)}
                onClick={() => onOpen(work)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onOpen(work)
                  }
                }}
              >
                <TableCell className="whitespace-nowrap text-muted-foreground">{date}</TableCell>
                <TableCell className="max-w-56">
                  <span className="block truncate font-medium">{work.patient.fullName}</span>
                  {work.patient.fileNumber ? (
                    <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
                      {work.patient.fileNumber}
                    </bdi>
                  ) : null}
                </TableCell>
                <TableCell className="max-w-48 truncate" title={workTitle(work)}>
                  {workTitle(work)}
                </TableCell>
                <TableCell className="max-w-40 truncate text-muted-foreground">
                  {work.doctor.name}
                </TableCell>
                <TableCell className="text-end tabular-nums">{money(work.total)}</TableCell>
                <TableCell className="text-end tabular-nums">{money(work.paid)}</TableCell>
                <TableCell>
                  <BalanceBadge work={work} />
                </TableCell>
                <TableCell>
                  <ChevronRight
                    className="size-4 text-muted-foreground rtl:-scale-x-100"
                    aria-hidden
                  />
                </TableCell>
              </TableRow>
            )
          })
        }
      </TableBodyState>
    </Table>
  )
}
