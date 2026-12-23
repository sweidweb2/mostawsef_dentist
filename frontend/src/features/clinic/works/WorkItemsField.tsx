import { Plus, Trash2 } from 'lucide-react'

import { FieldDescription, FieldError, FieldLabel } from '@/components/forms'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useI18n } from '@/i18n'
import type { WorkCategory } from '@/services/workCategories'
import { MAX_WORK_ITEMS } from '@/services/works'

import { formatPrice } from '../settings/price'
import { draftsTotal, emptyItem, type ItemDraft } from './workItems'

type WorkItemsFieldProps = {
  /** Prefix of the inputs' ids (one field per form). */
  id: string
  value: ItemDraft[]
  onChange: (value: ItemDraft[]) => void
  categories: WorkCategory[]
  error?: string
}

/**
 * The works (categories) of one record: each with a quantity and its own unit price, which starts
 * at the price list's and can be changed (a discount). Each category once; the total is the sum.
 */
export function WorkItemsField({ id, value, onChange, categories, error }: WorkItemsFieldProps) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  const nameOf = (categoryId: string) => categories.find((c) => c.id === categoryId)?.name

  const update = (key: string, patch: Partial<ItemDraft>) =>
    onChange(value.map((d) => (d.key === key ? { ...d, ...patch } : d)))

  function pickCategory(draft: ItemDraft, categoryId: string) {
    const category = categories.find((c) => c.id === categoryId)
    // A newly picked work starts at the list price.
    update(draft.key, { workCategoryId: categoryId, price: category ? String(category.price) : '' })
  }

  const isFull = value.length >= MAX_WORK_ITEMS
  // What can be on this record: the active categories, plus inactive ones it already has.
  const choosable = categories.filter(
    (c) => c.isActive || value.some((d) => d.workCategoryId === c.id),
  )

  return (
    <fieldset className="flex flex-col gap-2" aria-invalid={Boolean(error) || undefined}>
      <legend className="mb-2 text-sm font-medium">{t('works.items.label')}</legend>
      <div className="hidden grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_2rem] gap-2 text-xs text-muted-foreground sm:grid">
        <span>{t('works.category')}</span>
        <span>{t('works.items.quantity')}</span>
        <span>{t('works.items.unitPrice')}</span>
      </div>
      <ul className="flex flex-col gap-2">
        {value.map((draft, index) => {
          // Each category once: the others' choices are left out of this row's list.
          const taken = new Set(
            value.filter((d) => d.key !== draft.key).map((d) => d.workCategoryId),
          )
          // Inactive categories can't be picked anew; a row keeps the one it already has.
          const options = categories.filter(
            (c) => !taken.has(c.id) && (c.isActive || c.id === draft.workCategoryId),
          )
          const name = nameOf(draft.workCategoryId)
          const rowId = `${id}-${index}`
          return (
            <li
              key={draft.key}
              className="grid grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_2rem] items-start gap-2"
            >
              <div className="min-w-0">
                <FieldLabel htmlFor={`${rowId}-category`} className="sr-only">
                  {t('works.category')}
                </FieldLabel>
                <Select
                  items={Object.fromEntries(options.map((c) => [c.id, c.name]))}
                  value={draft.workCategoryId || null}
                  onValueChange={(v) => pickCategory(draft, (v as string | null) ?? '')}
                >
                  <SelectTrigger id={`${rowId}-category`} className="w-full">
                    <SelectValue
                      placeholder={
                        choosable.length ? t('works.chooseCategory') : t('works.noCategoriesYet')
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor={`${rowId}-quantity`} className="sr-only">
                  {t('works.items.quantity')}
                </FieldLabel>
                <Input
                  id={`${rowId}-quantity`}
                  inputMode="numeric"
                  dir="ltr"
                  className="rtl:text-right"
                  value={draft.quantity}
                  onChange={(e) => update(draft.key, { quantity: e.target.value })}
                />
              </div>
              <div>
                <FieldLabel htmlFor={`${rowId}-price`} className="sr-only">
                  {t('works.items.unitPrice')}
                </FieldLabel>
                <Input
                  id={`${rowId}-price`}
                  inputMode="decimal"
                  dir="ltr"
                  className="rtl:text-right"
                  value={draft.price}
                  onChange={(e) => update(draft.key, { price: e.target.value })}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={name ? t('works.items.remove', { name }) : t('works.items.removeEmpty')}
                title={name ? t('works.items.remove', { name }) : t('works.items.removeEmpty')}
                // A record keeps at least one work.
                disabled={value.length === 1}
                onClick={() => onChange(value.filter((d) => d.key !== draft.key))}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          )
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isFull || value.length >= choosable.length}
          onClick={() => onChange([...value, emptyItem()])}
        >
          <Plus aria-hidden />
          {t('works.items.add')}
        </Button>
        <p className="text-sm">
          <span className="text-muted-foreground">{t('works.items.total')}: </span>
          <span className="font-medium" data-testid={`${id}-total`}>
            {money(draftsTotal(value))}
          </span>
        </p>
      </div>
      {isFull ? (
        <FieldDescription>{t('works.items.maxReached', { max: MAX_WORK_ITEMS })}</FieldDescription>
      ) : null}
      <FieldError>{error}</FieldError>
    </fieldset>
  )
}
