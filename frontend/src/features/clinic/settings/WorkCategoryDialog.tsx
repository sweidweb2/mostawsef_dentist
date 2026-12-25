import { type FormEvent, useEffect, useState } from 'react'
import {
  QUANTITY_MODES,
  type QuantityMode,
  TOOTH_SELECTIONS,
  type ToothSelection,
} from '@shared/teeth'
import { z } from 'zod'

import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Form,
} from '@/components/forms'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { type Translate, useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import type { WorkCategory, WorkCategoryInput } from '@/services/workCategories'

import { FormDialogFooter } from '../components/FormDialogFooter'
import { useDialogAction } from '../hooks/useDialogAction'
import { DEFAULT_TOOTH_COLOR } from '../teeth/toothColors'
import { parsePrice } from './price'

export type WorkCategoryDialogState =
  { mode: 'create' } | { mode: 'edit'; category: WorkCategory } | null

/** Built per language: the messages are what the form shows. */
const formSchema = (t: Translate) =>
  z.object({
    name: z
      .string()
      .trim()
      .min(1, t('workCategory.errors.nameRequired'))
      .max(200, t('workCategory.errors.nameTooLong')),
    price: z
      .string()
      .trim()
      .min(1, t('workCategory.errors.priceRequired'))
      .refine((v) => parsePrice(v) !== null, t('workCategory.errors.priceFormat')),
  })

type FormField = 'name' | 'price'

type WorkCategoryDialogProps = {
  state: WorkCategoryDialogState
  onClose: () => void
  onSubmit: (input: WorkCategoryInput) => Promise<unknown>
  onDelete: (id: string) => Promise<void>
}

/** Create / edit / delete a price-list entry. Stays open (with the error) when the server refuses. */
export function WorkCategoryDialog({
  state,
  onClose,
  onSubmit,
  onDelete,
}: WorkCategoryDialogProps) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [toothSelection, setToothSelection] = useState<ToothSelection>('NONE')
  const [quantityMode, setQuantityMode] = useState<QuantityMode>('MANUAL')
  const [chartColor, setChartColor] = useState<string | null>(null)
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const { isBusy, run } = useDialogAction(onClose, state)

  useEffect(() => {
    const category = state?.mode === 'edit' ? state.category : null
    setName(category?.name ?? '')
    setPrice(category ? String(category.price) : '')
    setToothSelection(category?.toothSelection ?? 'NONE')
    setQuantityMode(category?.quantityMode ?? 'MANUAL')
    setChartColor(category?.chartColor ?? null)
    setErrors({})
  }, [state])

  if (!state) return <Dialog open={false} />

  const isEdit = state.mode === 'edit'

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t), { name, price })
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    const input: WorkCategoryInput = {
      name: parsed.data.name,
      price: parsePrice(parsed.data.price) ?? 0,
      toothSelection,
      // Per tooth only when every item has teeth.
      quantityMode: toothSelection === 'REQUIRED' ? quantityMode : 'MANUAL',
      chartColor,
    }
    void run(() => onSubmit(input), 'workCategory.toast.saveFailed')
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t('workCategory.editTitle') : t('workCategory.newTitle')}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? t('workCategory.editDescription') : t('workCategory.createDescription')}
          </DialogDescription>
        </DialogHeader>

        <Form onSubmit={submit} noValidate className="gap-4">
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name) || undefined}>
              <FieldLabel htmlFor="work-category-name">{t('workCategory.name')}</FieldLabel>
              <Input
                id="work-category-name"
                dir="auto"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={Boolean(errors.name) || undefined}
              />
              <FieldError>{errors.name}</FieldError>
            </Field>
            <Field data-invalid={Boolean(errors.price) || undefined}>
              <FieldLabel htmlFor="work-category-price">{t('workCategory.priceUsd')}</FieldLabel>
              <Input
                id="work-category-price"
                inputMode="decimal"
                dir="ltr"
                className="rtl:text-right"
                autoComplete="off"
                placeholder="0.00"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                aria-invalid={Boolean(errors.price) || undefined}
              />
              <FieldError>{errors.price}</FieldError>
            </Field>

            <Field>
              <FieldLabel htmlFor="work-category-teeth">
                {t('workCategory.toothSelection')}
              </FieldLabel>
              <Select
                items={Object.fromEntries(
                  TOOTH_SELECTIONS.map((v) => [v, t(`workCategory.toothSelections.${v}`)]),
                )}
                value={toothSelection}
                onValueChange={(v) => setToothSelection((v as ToothSelection | null) ?? 'NONE')}
              >
                <SelectTrigger id="work-category-teeth" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TOOTH_SELECTIONS.map((v) => (
                    <SelectItem key={v} value={v}>
                      {t(`workCategory.toothSelections.${v}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>{t('workCategory.toothSelectionHint')}</FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="work-category-quantity">
                {t('workCategory.quantityMode')}
              </FieldLabel>
              <Select
                items={Object.fromEntries(
                  QUANTITY_MODES.map((v) => [v, t(`workCategory.quantityModes.${v}`)]),
                )}
                value={toothSelection === 'REQUIRED' ? quantityMode : 'MANUAL'}
                onValueChange={(v) => setQuantityMode((v as QuantityMode | null) ?? 'MANUAL')}
                disabled={toothSelection !== 'REQUIRED'}
              >
                <SelectTrigger id="work-category-quantity" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {QUANTITY_MODES.map((v) => (
                    <SelectItem key={v} value={v}>
                      {t(`workCategory.quantityModes.${v}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>{t('workCategory.quantityModeHint')}</FieldDescription>
            </Field>

            {toothSelection !== 'NONE' ? (
              <Field>
                <FieldLabel htmlFor="work-category-color">
                  {t('workCategory.chartColor')}
                </FieldLabel>
                <div className="flex items-center gap-2">
                  <input
                    id="work-category-color"
                    type="color"
                    className="h-9 w-14 cursor-pointer rounded-md border bg-background p-1"
                    value={chartColor ?? DEFAULT_TOOTH_COLOR}
                    onChange={(e) => setChartColor(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={chartColor === null}
                    onClick={() => setChartColor(null)}
                  >
                    {t('workCategory.chartColorDefault')}
                  </Button>
                </div>
                <FieldDescription>{t('workCategory.chartColorHint')}</FieldDescription>
              </Field>
            ) : null}
            {isEdit ? (
              <p className="text-xs text-muted-foreground">{t('workCategory.settingsNote')}</p>
            ) : null}
          </FieldGroup>

          <FormDialogFooter
            isEdit={isEdit}
            onDelete={
              isEdit
                ? () =>
                    void run(() => onDelete(state.category.id), 'workCategory.toast.deleteFailed')
                : undefined
            }
            onCancel={onClose}
            isBusy={isBusy}
          />
        </Form>
      </DialogContent>
    </Dialog>
  )
}
