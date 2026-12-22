import { type FormEvent, useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { z } from 'zod'

import { Field, FieldError, FieldGroup, FieldLabel, Form } from '@/components/forms'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { type FieldErrors, parseForm } from '@/lib/form'
import { toastApiError } from '@/services/toast'
import type { WorkCategory, WorkCategoryInput } from '@/services/workCategories'

import { parsePrice } from './price'

export type WorkCategoryDialogState =
  { mode: 'create' } | { mode: 'edit'; category: WorkCategory } | null

const formSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200, 'Name is too long'),
  price: z
    .string()
    .trim()
    .min(1, 'Price is required')
    .refine((v) => parsePrice(v) !== null, 'Enter an amount like 25 or 25.50'),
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
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    const category = state?.mode === 'edit' ? state.category : null
    setName(category?.name ?? '')
    setPrice(category ? String(category.price) : '')
    setErrors({})
    setConfirmDelete(false)
    setIsBusy(false)
  }, [state])

  if (!state) return <Dialog open={false} />

  const isEdit = state.mode === 'edit'

  async function run(action: () => Promise<unknown>, failure: string) {
    setIsBusy(true)
    try {
      await action()
      onClose()
    } catch (error) {
      toastApiError(error, failure)
      setIsBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema, { name, price })
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    const input = { name: parsed.data.name, price: parsePrice(parsed.data.price) ?? 0 }
    void run(() => onSubmit(input), 'Could not save the work category')
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit work category' : 'New work category'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Change the name or the default price, or delete the category.'
              : 'Add a treatment to the price list.'}
          </DialogDescription>
        </DialogHeader>

        <Form onSubmit={submit} noValidate className="gap-4">
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name) || undefined}>
              <FieldLabel htmlFor="work-category-name">Name</FieldLabel>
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
              <FieldLabel htmlFor="work-category-price">Price (USD)</FieldLabel>
              <Input
                id="work-category-price"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                aria-invalid={Boolean(errors.price) || undefined}
              />
              <FieldError>{errors.price}</FieldError>
            </Field>
          </FieldGroup>

          <DialogFooter className="sm:justify-between">
            {isEdit ? (
              confirmDelete ? (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isBusy}
                  onClick={() =>
                    void run(
                      () => onDelete(state.category.id),
                      'Could not delete the work category',
                    )
                  }
                >
                  <Trash2 aria-hidden />
                  Confirm delete
                </Button>
              ) : (
                <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                  <Trash2 aria-hidden />
                  Delete
                </Button>
              )
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={isBusy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={isBusy}>
                {isEdit ? 'Save' : 'Create'}
              </Button>
            </div>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
