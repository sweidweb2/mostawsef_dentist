import { useState } from 'react'
import { toDateKey } from '@shared/appointment-status'
import { chartTypeForAge } from '@shared/teeth'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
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
import { queryKeys } from '@/lib/query'
import { getPatient } from '@/services/patients'
import type { WorkCategory } from '@/services/workCategories'
import { MAX_WORK_ITEMS } from '@/services/works'

import { ConfirmDialog } from '../components/ConfirmDialog'
import { formatPrice } from '../settings/price'
import { TeethDialog, type TeethDialogState } from '../teeth/TeethDialog'
import { DEFAULT_TOOTH_COLOR } from '../teeth/toothColors'
import { ToothIcon } from '../teeth/ToothIcon'
import { teethList } from '../teeth/toothNames'
import {
  draftsTotal,
  emptyItem,
  isQuantityFromTeeth,
  type ItemDraft,
  needsTeeth,
  savedTeethOf,
} from './workItems'

/** Visible above each input when narrow; in the wide layout the column headers say it. */
const rowLabel = 'text-xs font-normal text-muted-foreground @lg/items:sr-only'

/** How long a loaded patient is reused for its birth date (changes mark it stale at once). */
const PATIENT_REUSE_MS = 5 * 60 * 1000

type WorkItemsFieldProps = {
  /** Prefix of the inputs' ids (one field per form). */
  id: string
  value: ItemDraft[]
  onChange: (value: ItemDraft[]) => void
  categories: WorkCategory[]
  /** The record's patient: a new item's chart starts from their age. */
  patientId?: string | null
  error?: string
}

/**
 * The works (categories) of one record: each with a quantity and its own unit price, which starts
 * at the price list's and can be changed (a discount). Each category once; the total is the sum.
 * A category that takes teeth gets a tooth button: its chart opens in a dialog.
 */
export function WorkItemsField({
  id,
  value,
  onChange,
  categories,
  patientId,
  error,
}: WorkItemsFieldProps) {
  const { t, intl } = useI18n()
  const money = (n: number) => formatPrice(n, intl)
  const categoryOf = (categoryId: string) => categories.find((c) => c.id === categoryId)
  const nameOf = (categoryId: string) => categoryOf(categoryId)?.name

  // The patient's birth date picks a new item's chart (child / mixed / adult). Only the birth date
  // is used, so a patient already loaded (e.g. by the details page) is reused instead of fetched
  // again on every open; an edit of the patient or a work write marks it stale, which reloads it.
  const patient = useQuery({
    queryKey: queryKeys.patients.detail(patientId ?? ''),
    queryFn: ({ signal }) => getPatient(patientId!, signal),
    enabled: Boolean(patientId),
    staleTime: PATIENT_REUSE_MS,
  })
  const defaultChart = chartTypeForAge(patient.data?.dateOfBirth, toDateKey(new Date()))

  const [teethFor, setTeethFor] = useState<string | null>(null)
  const [dropTeeth, setDropTeeth] = useState<{ key: string; categoryId: string } | null>(null)

  const update = (key: string, patch: Partial<ItemDraft>) =>
    onChange(value.map((d) => (d.key === key ? { ...d, ...patch } : d)))

  function applyCategory(draft: ItemDraft, categoryId: string, clearTeeth: boolean) {
    const category = categoryOf(categoryId)
    const teeth = clearTeeth ? [] : draft.teeth
    // A newly picked work starts at the list price; per tooth, its quantity is the teeth.
    update(draft.key, {
      workCategoryId: categoryId,
      price: category ? String(category.price) : '',
      teeth,
      chartType: teeth.length > 0 ? draft.chartType : null,
      ...(category?.quantityMode === 'PER_TOOTH' && teeth.length > 0
        ? { quantity: String(teeth.length) }
        : {}),
    })
  }

  function pickCategory(draft: ItemDraft, categoryId: string) {
    const category = categoryOf(categoryId)
    // A category without teeth drops the row's teeth: ask first.
    if (category?.toothSelection === 'NONE' && draft.teeth.length > 0) {
      setDropTeeth({ key: draft.key, categoryId })
      return
    }
    applyCategory(draft, categoryId, false)
  }

  const isFull = value.length >= MAX_WORK_ITEMS
  // What can be on this record: the active categories, plus inactive ones it already has.
  const choosable = categories.filter(
    (c) => c.isActive || value.some((d) => d.workCategoryId === c.id),
  )

  const teethDraft = value.find((d) => d.key === teethFor)
  const teethCategory = teethDraft ? categoryOf(teethDraft.workCategoryId) : undefined
  const teethState: TeethDialogState =
    teethDraft && teethCategory
      ? {
          categoryName: teethCategory.name,
          chartType: teethDraft.chartType ?? defaultChart,
          teeth: teethDraft.teeth,
          color: teethCategory.chartColor ?? DEFAULT_TOOTH_COLOR,
          isRequired: needsTeeth({ ...teethDraft, teeth: [] }, teethCategory),
          isPerTooth: teethCategory.quantityMode === 'PER_TOOTH',
          hasSavedTeeth: (savedTeethOf(teethDraft)?.length ?? 0) > 0,
          isLocked: teethCategory.toothSelection === 'NONE',
        }
      : null

  return (
    <fieldset
      className="@container/items flex flex-col gap-2"
      aria-invalid={Boolean(error) || undefined}
    >
      <legend className="mb-2 text-sm font-medium">{t('works.items.label')}</legend>
      <div className="hidden grid-cols-[minmax(0,1fr)_2.25rem_4.5rem_6.5rem_2rem] gap-2 text-xs text-muted-foreground @lg/items:grid">
        <span>{t('works.category')}</span>
        {/* The teeth column: no header (the tooth button names itself); keeps the column. */}
        <span aria-hidden />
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
          const category = categoryOf(draft.workCategoryId)
          const name = category?.name
          const rowId = `${id}-${index}`
          // Hidden for categories without teeth, unless an old item kept some.
          const takesTeeth =
            category !== undefined && (category.toothSelection !== 'NONE' || draft.teeth.length > 0)
          const hasTeethButton = takesTeeth && name !== undefined
          const isMissingTeeth = needsTeeth(draft, category)
          const quantityFromTeeth = isQuantityFromTeeth(draft, category)
          return (
            <li
              key={draft.key}
              className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3 @lg/items:gap-1 @lg/items:border-0 @lg/items:bg-transparent @lg/items:p-0"
            >
              {/*
               * Narrow (phones, the appointment panel): a card — the work and its remove button,
               * then teeth · quantity · price, each with its label. Wide: one line under the
               * column headers. The remove button is placed explicitly so both orders hold.
               */}
              <div
                className={cn(
                  'grid items-end gap-x-2 gap-y-3 @lg/items:grid-cols-[minmax(0,1fr)_2.25rem_4.5rem_6.5rem_2rem] @lg/items:gap-y-2',
                  // Without a tooth button, quantity starts under the work (no empty column).
                  hasTeethButton
                    ? 'grid-cols-[auto_minmax(0,1fr)_minmax(0,1.4fr)_2rem]'
                    : 'grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_2rem]',
                )}
              >
                <div
                  className={cn(
                    'flex min-w-0 flex-col gap-1 @lg/items:col-span-1',
                    hasTeethButton ? 'col-span-3' : 'col-span-2',
                  )}
                >
                  <FieldLabel htmlFor={`${rowId}-category`} className={rowLabel}>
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
                {hasTeethButton ? (
                  <div className="flex flex-col gap-1">
                    <span aria-hidden className={rowLabel}>
                      {t('teeth.teethLabel')}
                    </span>
                    <Button
                      type="button"
                      variant={draft.teeth.length > 0 ? 'secondary' : 'outline'}
                      size="icon"
                      className={cn(
                        'relative',
                        isMissingTeeth && 'border-destructive text-destructive',
                      )}
                      aria-label={t('teeth.open', { name })}
                      title={t('teeth.open', { name })}
                      data-testid={`${rowId}-teeth`}
                      onClick={() => setTeethFor(draft.key)}
                    >
                      <ToothIcon aria-hidden />
                      {draft.teeth.length > 0 ? (
                        <span className="absolute -end-1.5 -top-1.5 rounded-full bg-primary px-1 text-[10px] leading-4 text-primary-foreground tabular-nums">
                          {draft.teeth.length}
                        </span>
                      ) : null}
                    </Button>
                  </div>
                ) : (
                  // Keeps the wide layout's teeth column; takes no cell when narrow.
                  <span className="hidden @lg/items:block" />
                )}
                <div className="flex min-w-0 flex-col gap-1">
                  <FieldLabel htmlFor={`${rowId}-quantity`} className={rowLabel}>
                    {t('works.items.quantity')}
                  </FieldLabel>
                  <Input
                    id={`${rowId}-quantity`}
                    inputMode="numeric"
                    dir="ltr"
                    className="rtl:text-right"
                    value={draft.quantity}
                    // Per tooth: the number of teeth, set by the chart.
                    readOnly={quantityFromTeeth}
                    aria-readonly={quantityFromTeeth || undefined}
                    title={quantityFromTeeth ? t('teeth.quantityFromTeeth') : undefined}
                    onChange={(e) => update(draft.key, { quantity: e.target.value })}
                  />
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <FieldLabel htmlFor={`${rowId}-price`} className={rowLabel}>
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
                  className={cn(
                    'row-start-1 text-muted-foreground hover:text-destructive @lg/items:col-start-5',
                    hasTeethButton ? 'col-start-4' : 'col-start-3',
                  )}
                  aria-label={
                    name ? t('works.items.remove', { name }) : t('works.items.removeEmpty')
                  }
                  title={name ? t('works.items.remove', { name }) : t('works.items.removeEmpty')}
                  // A record keeps at least one work.
                  disabled={value.length === 1}
                  onClick={() => onChange(value.filter((d) => d.key !== draft.key))}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
              {draft.teeth.length > 0 ? (
                <p className="text-xs text-muted-foreground" data-testid={`${rowId}-teeth-list`}>
                  {t('teeth.teethLabel')}:{' '}
                  <bdi dir="ltr" className="tabular-nums">
                    {teethList(draft.teeth)}
                  </bdi>
                </p>
              ) : isMissingTeeth ? (
                <p className="text-xs text-destructive">{t('teeth.pickHint')}</p>
              ) : null}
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
          <span className="text-base font-semibold tabular-nums" data-testid={`${id}-total`}>
            {money(draftsTotal(value))}
          </span>
        </p>
      </div>
      {isFull ? (
        <FieldDescription>{t('works.items.maxReached', { max: MAX_WORK_ITEMS })}</FieldDescription>
      ) : null}
      <FieldError>{error}</FieldError>

      <TeethDialog
        state={teethState}
        onClose={() => setTeethFor(null)}
        onSave={({ chartType, teeth }) => {
          if (teethDraft) {
            update(teethDraft.key, {
              teeth,
              chartType: teeth.length > 0 ? chartType : null,
              // Per tooth: the quantity follows the teeth (an old item without teeth keeps its own).
              ...(teethCategory?.quantityMode === 'PER_TOOTH' && teeth.length > 0
                ? { quantity: String(teeth.length) }
                : {}),
            })
          }
          setTeethFor(null)
        }}
      />
      <ConfirmDialog
        open={dropTeeth !== null}
        title={t('teeth.dropTitle')}
        description={t('teeth.dropWarning', {
          name: dropTeeth ? (nameOf(dropTeeth.categoryId) ?? '') : '',
        })}
        confirmLabel={t('teeth.dropConfirm')}
        destructive
        onCancel={() => setDropTeeth(null)}
        onConfirm={() => {
          const draft = value.find((d) => d.key === dropTeeth?.key)
          if (draft && dropTeeth) applyCategory(draft, dropTeeth.categoryId, true)
          setDropTeeth(null)
        }}
      />
    </fieldset>
  )
}
