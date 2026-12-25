import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Eye, Scale } from 'lucide-react'

import { DataTablePagination, TableBodyState } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { getSettlements, type Settlement } from '@/services/accounting'

import { formatDateKey } from '../patients/format'
import { formatPrice } from '../settings/price'
import { SettlementDialog } from './SettlementDialog'

const COLUMNS = 8

/**
 * The settlements of a day or month (one doctor's when filtered): active and voided, newest day
 * first, with the sums of the active ones. A row opens its snapshot.
 */
export function SettlementsSection({ period, doctorId }: { period: string; doctorId?: string }) {
  const { t, intl } = useI18n()
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [viewing, setViewing] = useState<string | null>(null)
  const params = { period, doctorId, page, limit }
  const data = useQuery({
    queryKey: queryKeys.accounting.settlements(params),
    queryFn: ({ signal }) => getSettlements(params, signal),
    placeholderData: keepPreviousData,
  })
  const totals = data.data?.totals
  const money = (n: number) => formatPrice(n, intl)

  return (
    <section aria-labelledby="settlements-title" className="mt-6 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="settlements-title" className="flex items-center gap-2 text-base font-semibold">
          <Scale aria-hidden className="size-4 text-muted-foreground" />
          {t('accounting.settlement.list.title')}
        </h2>
        {totals && totals.count > 0 ? (
          <p className="text-sm text-muted-foreground tabular-nums" data-testid="settlement-totals">
            {t('accounting.settlement.list.activeCount', { count: totals.count })} ·{' '}
            {t('accounting.settlement.lab')} {money(totals.lab)} ·{' '}
            {t('accounting.settlement.doctor')} {money(totals.doctorAmount)} ·{' '}
            {t('accounting.settlement.center')} {money(totals.centerAmount)}
          </p>
        ) : null}
      </div>

      <AsyncState
        isLoading={false}
        error={data.isFetching ? undefined : (data.error ?? undefined)}
        onRetry={() => void data.refetch()}
      >
        <Table aria-label={t('accounting.settlement.list.label')} aria-busy={data.isFetching}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('accounting.settlement.list.day')}</TableHead>
              <TableHead>{t('accounting.settlement.list.doctor')}</TableHead>
              <TableHead className="text-end">{t('accounting.settlement.total')}</TableHead>
              <TableHead className="text-end">{t('accounting.settlement.lab')}</TableHead>
              <TableHead className="text-end">{t('accounting.settlement.doctor')}</TableHead>
              <TableHead className="text-end">{t('accounting.settlement.center')}</TableHead>
              <TableHead>{t('accounting.settlement.list.status')}</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">{t('common.open')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBodyState
            rows={data.data?.rows.data}
            isLoading={data.isFetching && !data.data}
            columns={COLUMNS}
            skeletonRows={3}
            emptyIcon={Scale}
            emptyText={t('accounting.settlement.list.empty')}
          >
            {(rows) =>
              rows.map((row) => (
                <SettlementRow key={row.id} settlement={row} onView={() => setViewing(row.id)} />
              ))
            }
          </TableBodyState>
        </Table>
        {data.data && data.data.rows.meta.total > limit ? (
          <DataTablePagination
            className="pt-3"
            page={page}
            limit={limit}
            total={data.data.rows.meta.total}
            onPageChange={setPage}
            onLimitChange={(next) => {
              setLimit(next)
              setPage(1)
            }}
          />
        ) : null}
      </AsyncState>

      <SettlementDialog id={viewing} onClose={() => setViewing(null)} />
    </section>
  )
}

function SettlementRow({ settlement, onView }: { settlement: Settlement; onView: () => void }) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  const isVoided = settlement.voidedAt !== null
  const day = formatDateKey(settlement.day, intl)
  return (
    <TableRow
      data-settlement={settlement.id}
      className={isVoided ? 'text-muted-foreground' : undefined}
    >
      <TableCell>{day}</TableCell>
      <TableCell>{settlement.doctorName}</TableCell>
      <TableCell className="text-end tabular-nums">{money(settlement.total)}</TableCell>
      <TableCell className="text-end tabular-nums">{money(settlement.lab)}</TableCell>
      <TableCell className="text-end tabular-nums">{money(settlement.doctorAmount)}</TableCell>
      <TableCell className="text-end tabular-nums">{money(settlement.centerAmount)}</TableCell>
      <TableCell>
        <span className="flex flex-wrap gap-1">
          {isVoided ? (
            <Badge variant="outline">{t('accounting.settlement.voided')}</Badge>
          ) : (
            <Badge variant="secondary">{t('accounting.settlement.active')}</Badge>
          )}
          {settlement.isChanged ? (
            <Badge variant="destructive">{t('accounting.settlement.changed')}</Badge>
          ) : null}
        </span>
      </TableCell>
      <TableCell>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('accounting.settlement.list.view', { doctor: settlement.doctorName, day })}
          onClick={onView}
        >
          <Eye aria-hidden />
        </Button>
      </TableCell>
    </TableRow>
  )
}
