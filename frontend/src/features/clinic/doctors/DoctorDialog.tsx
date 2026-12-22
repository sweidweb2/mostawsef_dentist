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
import type { Doctor, DoctorInput } from '@/services/doctors'
import { toastApiError } from '@/services/toast'

export type DoctorDialogState = { mode: 'create' } | { mode: 'edit'; doctor: Doctor } | null

const formSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120, 'Name is too long'),
  phone: z.string().trim().max(40, 'Phone is too long'),
})

type FormField = 'name' | 'phone'

type DoctorDialogProps = {
  state: DoctorDialogState
  onClose: () => void
  onSubmit: (input: DoctorInput) => Promise<unknown>
  onDelete: (id: string) => Promise<void>
}

/** Create / edit / delete a doctor. Stays open (with the error) when the server refuses. */
export function DoctorDialog({ state, onClose, onSubmit, onDelete }: DoctorDialogProps) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    const doctor = state?.mode === 'edit' ? state.doctor : null
    setName(doctor?.name ?? '')
    setPhone(doctor?.phone ?? '')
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
    const parsed = parseForm(formSchema, { name, phone })
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    const input = { name: parsed.data.name, phone: parsed.data.phone || null }
    void run(() => onSubmit(input), 'Could not save the doctor')
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit doctor' : 'New doctor'}</DialogTitle>
          <DialogDescription>
            {isEdit ? 'Change the details, or delete the doctor.' : 'Add a doctor to the clinic.'}
          </DialogDescription>
        </DialogHeader>

        <Form onSubmit={submit} noValidate className="gap-4">
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name) || undefined}>
              <FieldLabel htmlFor="doctor-name">Name</FieldLabel>
              <Input
                id="doctor-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={Boolean(errors.name) || undefined}
              />
              <FieldError>{errors.name}</FieldError>
            </Field>
            <Field data-invalid={Boolean(errors.phone) || undefined}>
              <FieldLabel htmlFor="doctor-phone">Phone (optional)</FieldLabel>
              <Input
                id="doctor-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                aria-invalid={Boolean(errors.phone) || undefined}
              />
              <FieldError>{errors.phone}</FieldError>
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
                    void run(() => onDelete(state.doctor.id), 'Could not delete the doctor')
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
