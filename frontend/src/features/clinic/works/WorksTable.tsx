import { cn } from 'cn'
import { ChevronRight, ClipboardList } from 'lucide-react'

import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useI18n } from '@/i18n'
import type { Work } from '@/services/works'

import { formatPrice } from '../settings/price'
import { BALANCE_TONE } from './balance'
import { BalanceBadge } from './BalanceBadge'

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
  const { t, intl, formatDate } = useI18n()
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
      <TableBody className={isLoading && rows ? 'opacity-60 transition-opacity' : undefined}>
        {!rows ? (
          Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <TableRow key={i}>
              <TableCell colSpan={COLUMNS}>
                <Skeleton className="h-6 w-full" />
              </TableCell>
            </TableRow>
          ))
        ) : rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={COLUMNS} className="h-32 text-center text-muted-foreground">
              <ClipboardList className="mx-auto mb-2 size-6" aria-hidden />
              {t('works.noMatch')}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((work) => {
            const date = formatDate(new Date(work.createdAt), {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            })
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
                  <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
                    {work.patient.fileNumber}
                  </bdi>
                </TableCell>
                <TableCell className="max-w-48 truncate">{work.workCategory.name}</TableCell>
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
        )}
      </TableBody>
    </Table>
  )
}
