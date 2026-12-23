import { type FormEvent, useEffect, useState } from 'react'
import { z } from 'zod'

import { Field, FieldError, FieldGroup, FieldLabel, Form } from '@/components/forms'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { type Translate, useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import type { Doctor, DoctorInput } from '@/services/doctors'

import { FormDialogFooter } from '../components/FormDialogFooter'
import { useDialogAction } from '../hooks/useDialogAction'

export type DoctorDialogState = { mode: 'create' } | { mode: 'edit'; doctor: Doctor } | null

/** Built per language: the messages are what the form shows. */
const formSchema = (t: Translate) =>
  z.object({
    name: z
      .string()
      .trim()
      .min(1, t('doctors.errors.nameRequired'))
      .max(120, t('doctors.errors.nameTooLong')),
    phone: z.string().trim().max(40, t('doctors.errors.phoneTooLong')),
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
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const { isBusy, run } = useDialogAction(onClose, state)

  useEffect(() => {
    const doctor = state?.mode === 'edit' ? state.doctor : null
    setName(doctor?.name ?? '')
    setPhone(doctor?.phone ?? '')
    setErrors({})
  }, [state])

  if (!state) return <Dialog open={false} />

  const isEdit = state.mode === 'edit'

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t), { name, phone })
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    const input = { name: parsed.data.name, phone: parsed.data.phone || null }
    void run(() => onSubmit(input), 'doctors.toast.saveFailed')
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{isEdit ? t('doctors.editDoctor') : t('doctors.newDoctor')}</DialogTitle>
          <DialogDescription>
            {isEdit ? t('doctors.editDescription') : t('doctors.createDescription')}
          </DialogDescription>
        </DialogHeader>

        <Form onSubmit={submit} noValidate className="gap-4">
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name) || undefined}>
              <FieldLabel htmlFor="doctor-name">{t('doctors.name')}</FieldLabel>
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
              <FieldLabel htmlFor="doctor-phone">{t('doctors.phoneOptional')}</FieldLabel>
              <Input
                id="doctor-phone"
                type="tel"
                dir="ltr"
                className="rtl:text-right"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                aria-invalid={Boolean(errors.phone) || undefined}
              />
              <FieldError>{errors.phone}</FieldError>
            </Field>
          </FieldGroup>

          <FormDialogFooter
            isEdit={isEdit}
            onDelete={
              isEdit
                ? () => void run(() => onDelete(state.doctor.id), 'doctors.toast.deleteFailed')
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
