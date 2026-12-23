import { useMemo, useState } from 'react'
import { ListChecks, Plus } from 'lucide-react'

import { SearchInput } from '@/components/data-table/search-input'
import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import { type I18n, useI18n } from '@/i18n'
import type { WorkCategory } from '@/services/workCategories'

import { formatPrice, matchesSearch } from './price'
import { SettingsSection } from './SettingsSection'
import { type SplitTableColumn, SplitTables } from './SplitTables'
import { useWorkCategories } from './useWorkCategories'
import { WorkCategoryDialog, type WorkCategoryDialogState } from './WorkCategoryDialog'

const categoryColumns = ({ t, intl }: I18n): SplitTableColumn<WorkCategory>[] => [
  { header: t('settings.priceList.name'), cell: (c) => c.name, dirAuto: true },
  {
    header: t('settings.priceList.price'),
    className: 'w-24 text-center tabular-nums',
    cell: (c) => formatPrice(c.price, intl),
  },
]

/** Settings · Price list — the clinic's work categories and their default prices. */
export function WorkCategoriesSection() {
  const i18n = useI18n()
  const { t, formatNumber } = i18n
  const { categories, isLoading, error, reload, create, update, remove } = useWorkCategories()
  const [dialog, setDialog] = useState<WorkCategoryDialogState>(null)
  const [search, setSearch] = useState('')

  const visible = useMemo(
    () => categories.filter((c) => matchesSearch(c.name, search)),
    [categories, search],
  )

  return (
    <>
      <SettingsSection
        id="price-list"
        title={t('settings.priceList.title')}
        description={t('settings.priceList.description')}
        action={
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <Plus aria-hidden />
            {t('settings.priceList.new')}
          </Button>
        }
      >
        <CardContent className="flex flex-col gap-4">
          <AsyncState isLoading={isLoading} error={error} onRetry={reload}>
            {categories.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <ListChecks className="size-8 text-muted-foreground" aria-hidden />
                <p className="text-sm text-muted-foreground">{t('settings.priceList.empty')}</p>
              </div>
            ) : (
              <>
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  label={t('settings.priceList.search')}
                  placeholder={t('settings.priceList.searchPlaceholder')}
                  debounceMs={150}
                  className="sm:max-w-xs"
                />
                {visible.length === 0 ? (
                  <p className="rounded-md border py-6 text-center text-sm text-muted-foreground">
                    {t('settings.priceList.noMatch', { search })}
                  </p>
                ) : (
                  <SplitTables
                    label={t('settings.priceList.tableLabel')}
                    items={visible}
                    getKey={(c) => c.id}
                    getName={(c) => c.name}
                    columns={categoryColumns(i18n)}
                    onEdit={(category) => setDialog({ mode: 'edit', category })}
                    active={{
                      isActive: (c) => c.isActive,
                      onToggle: (c, isActive) =>
                        update(c.id, { name: c.name, price: c.price, isActive }),
                    }}
                  />
                )}
                <p className="text-xs text-muted-foreground">{t('settings.table.activeHint')}</p>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {visible.length === categories.length
                    ? t('settings.priceList.count', { count: formatNumber(categories.length) })
                    : t('settings.priceList.filteredCount', {
                        visible: formatNumber(visible.length),
                        total: formatNumber(categories.length),
                      })}
                </p>
              </>
            )}
          </AsyncState>
        </CardContent>
      </SettingsSection>

      <WorkCategoryDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onSubmit={(input) =>
          dialog?.mode === 'edit' ? update(dialog.category.id, input) : create(input)
        }
        onDelete={remove}
      />
    </>
  )
}
