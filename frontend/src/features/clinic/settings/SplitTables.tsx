import { cn } from 'cn'
import { Pencil } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

import { splitIntoColumns } from './price'

/** Side-by-side tables on wide screens (stacked, same order, on narrow ones). */
const TABLES = 3

export type SplitTableColumn<T> = {
  header: string
  /** Width / alignment classes for both the header and the cells. */
  className?: string
  cell: (item: T) => ReactNode
  /** Let text pick its own direction (Arabic / Latin names). */
  dirAuto?: boolean
}

type SplitTablesProps<T> = {
  /** Accessible name of the whole group; each table gets `<label>, column N`. */
  label: string
  items: readonly T[]
  getKey: (item: T) => string
  /** Name read by the row's edit button (`Edit <name>`). */
  getName: (item: T) => string
  columns: SplitTableColumn<T>[]
  onEdit: (item: T) => void
}

/**
 * A sorted list split into three compact tables side by side (read top-to-bottom, then
 * left-to-right), each row ending in an edit button. Settings sections share it.
 */
export function SplitTables<T>({
  label,
  items,
  getKey,
  getName,
  columns,
  onEdit,
}: SplitTablesProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid grid-cols-1 items-start gap-3 lg:grid-cols-3"
    >
      {splitIntoColumns(items, TABLES).map((chunk, index) => (
        <div key={index} className="overflow-hidden rounded-md border">
          <Table
            aria-label={`${label}, column ${index + 1}`}
            className="[&_td:not(:last-child)]:border-r [&_th:not(:last-child)]:border-r"
          >
            <TableHeader className={cn('bg-muted/50', index > 0 && 'hidden lg:table-header-group')}>
              <TableRow>
                {columns.map((column) => (
                  <TableHead
                    key={column.header}
                    className={cn('h-8 text-center', column.className)}
                  >
                    {column.header}
                  </TableHead>
                ))}
                <TableHead className="h-8 w-10">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {chunk.map((item) => (
                <TableRow key={getKey(item)}>
                  {columns.map((column) => (
                    <TableCell
                      key={column.header}
                      dir={column.dirAuto ? 'auto' : undefined}
                      className={cn('py-1 whitespace-normal', column.className)}
                    >
                      {column.cell(item)}
                    </TableCell>
                  ))}
                  <TableCell className="py-1 text-center">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Edit ${getName(item)}`}
                      onClick={() => onEdit(item)}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
    </div>
  )
}
