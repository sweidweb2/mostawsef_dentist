import { useMemo, useState } from 'react'
import { cn } from 'cn'
import { ListChecks, Pencil, Plus } from 'lucide-react'

import { SearchInput } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

import { formatPrice, matchesSearch, splitIntoColumns } from './price'
import { useWorkCategories } from './useWorkCategories'
import { WorkCategoryDialog, type WorkCategoryDialogState } from './WorkCategoryDialog'

/** Side-by-side tables on wide screens (stacked, same order, on narrow ones). */
const COLUMNS = 3

/** Settings · Price list — the clinic's work categories and their default prices. */
export function WorkCategoriesSection() {
  const { categories, isLoading, error, reload, create, update, remove } = useWorkCategories()
  const [dialog, setDialog] = useState<WorkCategoryDialogState>(null)
  const [search, setSearch] = useState('')

  const visible = useMemo(
    () => categories.filter((c) => matchesSearch(c.name, search)),
    [categories, search],
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Price list</h2>
        </CardTitle>
        <CardDescription>
          Work categories and their default price. A treatment can still be charged differently.
        </CardDescription>
        <CardAction>
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <Plus aria-hidden />
            New work category
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <AsyncState isLoading={isLoading} error={error} onRetry={reload}>
          {categories.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <ListChecks className="size-8 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">No work categories yet.</p>
            </div>
          ) : (
            <>
              <SearchInput
                value={search}
                onChange={setSearch}
                label="Search work categories"
                placeholder="Search by name…"
                debounceMs={150}
                className="sm:max-w-xs"
              />
              {visible.length === 0 ? (
                <p className="rounded-md border py-6 text-center text-sm text-muted-foreground">
                  No work category matches “{search}”.
                </p>
              ) : (
                <div
                  role="group"
                  aria-label="Work categories"
                  className="grid grid-cols-1 items-start gap-3 lg:grid-cols-3"
                >
                  {splitIntoColumns(visible, COLUMNS).map((column, index) => (
                    <div key={index} className="overflow-hidden rounded-md border">
                      <Table
                        aria-label={`Work categories, column ${index + 1}`}
                        className="[&_td:not(:last-child)]:border-r [&_th:not(:last-child)]:border-r"
                      >
                        <TableHeader
                          className={cn('bg-muted/50', index > 0 && 'hidden lg:table-header-group')}
                        >
                          <TableRow>
                            <TableHead className="h-8 text-center">Name</TableHead>
                            <TableHead className="h-8 w-24 text-center">Price</TableHead>
                            <TableHead className="h-8 w-10">
                              <span className="sr-only">Actions</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {column.map((category) => (
                            <TableRow key={category.id}>
                              <TableCell dir="auto" className="py-1 whitespace-normal">
                                {category.name}
                              </TableCell>
                              <TableCell className="py-1 text-center tabular-nums">
                                {formatPrice(category.price)}
                              </TableCell>
                              <TableCell className="py-1 text-center">
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={`Edit ${category.name}`}
                                  onClick={() => setDialog({ mode: 'edit', category })}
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
              )}
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {visible.length === categories.length
                  ? `${categories.length} work categories`
                  : `${visible.length} of ${categories.length} work categories`}
              </p>
            </>
          )}
        </AsyncState>
      </CardContent>

      <WorkCategoryDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onSubmit={(input) =>
          dialog?.mode === 'edit' ? update(dialog.category.id, input) : create(input)
        }
        onDelete={remove}
      />
    </Card>
  )
}
