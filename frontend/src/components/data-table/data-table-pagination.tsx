import { cn } from 'cn'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
} from '@/components/ui/pagination'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useI18n } from '@/i18n'

import { DEFAULT_PAGE_SIZES, getPageItems, totalPagesFor } from './page-items'

type DataTablePaginationProps = {
  page: number
  limit: number
  total: number
  onPageChange: (page: number) => void
  onLimitChange: (limit: number) => void
  pageSizes?: readonly number[]
  className?: string
}

/** Footer of a paginated table: range summary · centered numbered pages · rows per page. */
export function DataTablePagination({
  page,
  limit,
  total,
  onPageChange,
  onLimitChange,
  pageSizes = DEFAULT_PAGE_SIZES,
  className,
}: DataTablePaginationProps) {
  const { t, formatNumber } = useI18n()
  const totalPages = totalPagesFor(total, limit)
  const first = total === 0 ? 0 : (page - 1) * limit + 1
  const last = Math.min(page * limit, total)
  const sizeItems = Object.fromEntries(pageSizes.map((size) => [String(size), String(size)]))

  return (
    <div
      data-slot="data-table-pagination"
      className={cn(
        'grid items-center gap-3 text-sm text-muted-foreground md:grid-cols-[1fr_auto_1fr]',
        className,
      )}
    >
      <p className="text-center md:text-start" aria-live="polite">
        {total === 0
          ? t('dataTable.noRecords')
          : t('dataTable.showing', {
              from: formatNumber(first),
              to: formatNumber(last),
              total: formatNumber(total),
            })}
      </p>

      <Pagination className="md:w-auto">
        <PaginationContent>
          <PaginationItem>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('dataTable.previousPage')}
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeftIcon className="rtl:-scale-x-100" />
            </Button>
          </PaginationItem>
          {getPageItems(page, totalPages).map((item) =>
            typeof item === 'number' ? (
              <PaginationItem key={item}>
                <Button
                  variant={item === page ? 'outline' : 'ghost'}
                  size="icon"
                  aria-label={t('dataTable.page', { page: item })}
                  aria-current={item === page ? 'page' : undefined}
                  onClick={() => item !== page && onPageChange(item)}
                >
                  {item}
                </Button>
              </PaginationItem>
            ) : (
              <PaginationItem key={item}>
                <PaginationEllipsis />
              </PaginationItem>
            ),
          )}
          <PaginationItem>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('dataTable.nextPage')}
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              <ChevronRightIcon className="rtl:-scale-x-100" />
            </Button>
          </PaginationItem>
        </PaginationContent>
      </Pagination>

      <div className="flex items-center justify-center gap-2 md:justify-end">
        <span id="rows-per-page">{t('dataTable.rowsPerPage')}</span>
        <Select
          items={sizeItems}
          value={String(limit)}
          onValueChange={(value) => value && onLimitChange(Number(value))}
        >
          <SelectTrigger size="sm" aria-labelledby="rows-per-page" className="w-18">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {pageSizes.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {size}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
