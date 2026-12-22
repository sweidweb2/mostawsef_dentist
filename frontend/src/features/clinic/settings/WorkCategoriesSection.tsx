import { useMemo, useState } from 'react'
import { ListChecks, Plus } from 'lucide-react'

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
import type { WorkCategory } from '@/services/workCategories'

import { formatPrice, matchesSearch } from './price'
import { type SplitTableColumn, SplitTables } from './SplitTables'
import { useWorkCategories } from './useWorkCategories'
import { WorkCategoryDialog, type WorkCategoryDialogState } from './WorkCategoryDialog'

const CATEGORY_COLUMNS: SplitTableColumn<WorkCategory>[] = [
  { header: 'Name', cell: (c) => c.name, dirAuto: true },
  {
    header: 'Price',
    className: 'w-24 text-center tabular-nums',
    cell: (c) => formatPrice(c.price),
  },
]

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
                <SplitTables
                  label="Work categories"
                  items={visible}
                  getKey={(c) => c.id}
                  getName={(c) => c.name}
                  columns={CATEGORY_COLUMNS}
                  onEdit={(category) => setDialog({ mode: 'edit', category })}
                />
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
