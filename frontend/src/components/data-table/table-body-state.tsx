import { cn } from 'cn'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { TableBody, TableCell, TableRow } from '@/components/ui/table'

type TableBodyStateProps<T> = {
  /** undefined = first load (skeleton rows). */
  rows: T[] | undefined
  /** Dims the current rows while the next page loads. */
  isLoading: boolean
  /** Column count, so the skeleton and empty rows span the whole table. */
  columns: number
  skeletonRows: number
  emptyIcon: LucideIcon
  emptyText: ReactNode
  /** Height of the empty row (default `h-32`). */
  emptyClassName?: string
  children: (rows: T[]) => ReactNode
}

/** Body of a list table: skeleton rows on first load, an empty row, else the rows. */
export function TableBodyState<T>({
  rows,
  isLoading,
  columns,
  skeletonRows,
  emptyIcon: EmptyIcon,
  emptyText,
  emptyClassName = 'h-32',
  children,
}: TableBodyStateProps<T>) {
  return (
    <TableBody className={isLoading && rows ? 'opacity-60 transition-opacity' : undefined}>
      {!rows ? (
        Array.from({ length: skeletonRows }, (_, i) => (
          <TableRow key={i}>
            <TableCell colSpan={columns}>
              <Skeleton className="h-6 w-full" />
            </TableCell>
          </TableRow>
        ))
      ) : rows.length === 0 ? (
        <TableRow>
          <TableCell
            colSpan={columns}
            className={cn(emptyClassName, 'text-center text-muted-foreground')}
          >
            <EmptyIcon className="mx-auto mb-2 size-6" aria-hidden />
            {emptyText}
          </TableCell>
        </TableRow>
      ) : (
        children(rows)
      )}
    </TableBody>
  )
}
