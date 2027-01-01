import { type ReactNode, useState } from 'react'
import { cn } from 'cn'
import { Pencil } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useI18n } from '@/i18n'

import { splitIntoColumns } from './price'

/**
 * Side-by-side tables on wide screens (stacked, same order, on narrow ones). Two, so each keeps
 * room for its columns beside the Settings side card.
 */
const TABLES = 2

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
  /** An "Active" switch per row; inactive rows are dimmed. */
  active?: {
    isActive: (item: T) => boolean
    onToggle: (item: T, isActive: boolean) => Promise<unknown>
  }
}

/**
 * A sorted list split into two compact tables side by side (read top-to-bottom, then in the
 * reading direction), each row ending in an edit button. Settings sections share it.
 */
export function SplitTables<T>({
  label,
  items,
  getKey,
  getName,
  columns,
  onEdit,
  active,
}: SplitTablesProps<T>) {
  const { t, toastError } = useI18n()
  // Rows whose switch is saving (each waits for the server).
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())

  async function toggle(item: T, isActive: boolean) {
    const key = getKey(item)
    setSaving((prev) => new Set(prev).add(key))
    try {
      await active?.onToggle(item, isActive)
    } catch (error) {
      toastError(error, 'settings.table.toggleFailed')
    } finally {
      setSaving((prev) => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
    }
  }

  return (
    <div
      role="group"
      aria-label={label}
      className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2"
    >
      {splitIntoColumns(items, TABLES).map((chunk, index) => (
        <div key={index} className="overflow-hidden rounded-md border">
          <Table
            aria-label={t('settings.table.column', { label, n: index + 1 })}
            className="[&_td:not(:last-child)]:border-e [&_th:not(:last-child)]:border-e"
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
                {active ? (
                  <TableHead className="h-8 w-16 text-center">
                    {t('settings.table.active')}
                  </TableHead>
                ) : null}
                <TableHead className="h-8 w-10">
                  <span className="sr-only">{t('settings.table.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {chunk.map((item) => (
                <TableRow
                  key={getKey(item)}
                  data-inactive={active && !active.isActive(item) ? '' : undefined}
                  className="data-inactive:text-muted-foreground"
                >
                  {columns.map((column) => (
                    <TableCell
                      key={column.header}
                      className={cn('py-1 whitespace-normal', column.className)}
                    >
                      {column.dirAuto ? (
                        // On an inner block, not the cell: a right-to-left cell would move its
                        // `border-e` to the table's outer edge (where it is clipped).
                        <span dir="auto" className="block">
                          {column.cell(item)}
                        </span>
                      ) : (
                        column.cell(item)
                      )}
                    </TableCell>
                  ))}
                  {active ? (
                    <TableCell className="py-1 text-center">
                      <Switch
                        size="sm"
                        checked={active.isActive(item)}
                        disabled={saving.has(getKey(item))}
                        aria-label={t('settings.table.activeToggle', { name: getName(item) })}
                        onCheckedChange={(checked) => void toggle(item, checked)}
                      />
                    </TableCell>
                  ) : null}
                  <TableCell className="py-1 text-center">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t('settings.table.edit', { name: getName(item) })}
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
