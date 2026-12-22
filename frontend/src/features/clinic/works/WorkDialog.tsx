import { type FormEvent, useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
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
  DialogFooter,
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
import { type MessageKey, type Translate, useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import type { PatientOption } from '@/services/appointments'
import { createWork, deleteWork, updateWork, type Work, type WorkInput } from '@/services/works'

import { PatientPicker } from '../appointments/PatientPicker'
import { useDoctors } from '../doctors/useDoctors'
import { formatPrice, parsePrice } from '../settings/price'
import { useWorkCategories } from '../settings/useWorkCategories'
import { useWorkCache } from './useWorkCache'

export type WorkDialogState =
  { mode: 'create'; patient?: PatientOption } | { mode: 'edit'; work: Work } | null

type FormField = 'patient' | 'doctorId' | 'workCategoryId' | 'total'

/** Built per language: the messages are what the form shows. */
const formSchema = (t: Translate) =>
  z.object({
    patient: z.custom<PatientOption>((v) => v !== null, t('works.errors.choosePatient')),
    doctorId: z.string().min(1, t('works.errors.chooseDoctor')),
    workCategoryId: z.string().min(1, t('works.errors.chooseCategory')),
    total: z
      .string()
      .trim()
      .min(1, t('works.errors.totalRequired'))
      .refine((v) => parsePrice(v) !== null, t('works.errors.totalFormat')),
  })

const toPatientOption = (work: Work): PatientOption => ({ ...work.patient, phone: null })

type WorkDialogProps = {
  state: WorkDialogState
  onClose: () => void
  /** After a create/update succeeded. */
  onSaved?: (work: Work) => void
  /** After a delete succeeded. */
  onDeleted?: (id: string) => void
}

/** Create / edit / delete a work. Stays open (with the error) when the server refuses. */
export function WorkDialog({ state, onClose, onSaved, onDeleted }: WorkDialogProps) {
  const { t, intl, toastError } = useI18n()
  const { doctors } = useDoctors()
  const { categories } = useWorkCategories()
  const syncCache = useWorkCache()

  const [patient, setPatient] = useState<PatientOption | null>(null)
  const [doctorId, setDoctorId] = useState('')
  const [workCategoryId, setWorkCategoryId] = useState('')
  const [total, setTotal] = useState('')
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    const work = state?.mode === 'edit' ? state.work : null
    setPatient(
      work ? toPatientOption(work) : state?.mode === 'create' ? (state.patient ?? null) : null,
    )
    setDoctorId(work?.doctorId ?? '')
    setWorkCategoryId(work?.workCategoryId ?? '')
    setTotal(work ? String(work.total) : '')
    setErrors({})
    setConfirmDelete(false)
    setIsBusy(false)
  }, [state])

  if (!state) return <Dialog open={false} />

  const editing = state.mode === 'edit' ? state.work : null
  const category = categories.find((c) => c.id === workCategoryId)
  const parsedTotal = parsePrice(total)
  const isBelowPaid = editing !== null && parsedTotal !== null && parsedTotal < editing.paid

  const doctorItems = Object.fromEntries(doctors.map((d) => [d.id, d.name]))
  const categoryItems = Object.fromEntries(categories.map((c) => [c.id, c.name]))

  function pickCategory(id: string) {
    setWorkCategoryId(id)
    // A new work starts at the list price; an existing one keeps what was agreed.
    const picked = categories.find((c) => c.id === id)
    if (picked && !editing) setTotal(String(picked.price))
  }

  async function run(action: () => Promise<void>, failure: MessageKey) {
    setIsBusy(true)
    try {
      await action()
      onClose()
    } catch (error) {
      toastError(error, failure)
      setIsBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t), { patient, doctorId, workCategoryId, total })
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    const input: WorkInput = {
      patientId: parsed.data.patient.id,
      doctorId: parsed.data.doctorId,
      workCategoryId: parsed.data.workCategoryId,
      total: parsePrice(parsed.data.total) ?? 0,
    }
    void run(async () => {
      const saved = editing ? await updateWork(editing.id, input) : await createWork(input)
      syncCache(saved)
      onSaved?.(saved)
    }, 'works.toast.saveFailed')
  }

  function remove(work: Work) {
    void run(async () => {
      await deleteWork(work.id)
      syncCache(undefined, work.id)
      onDeleted?.(work.id)
    }, 'works.toast.deleteFailed')
  }

  const hasPayments = editing !== null && editing.paid > 0

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? t('works.editWork') : t('works.newWork')}</DialogTitle>
          <DialogDescription>
            {editing ? t('works.editDescription') : t('works.createDescription')}
          </DialogDescription>
        </DialogHeader>

        <Form onSubmit={submit} noValidate className="gap-4">
          <FieldGroup>
            <Field data-invalid={Boolean(errors.patient) || undefined}>
              <FieldLabel htmlFor="work-patient">{t('works.patient')}</FieldLabel>
              <PatientPicker
                id="work-patient"
                value={patient}
                onChange={setPatient}
                invalid={Boolean(errors.patient)}
              />
              <FieldError>{errors.patient}</FieldError>
            </Field>

            <Field data-invalid={Boolean(errors.workCategoryId) || undefined}>
              <FieldLabel htmlFor="work-category">{t('works.category')}</FieldLabel>
              <Select
                items={categoryItems}
                value={workCategoryId || null}
                onValueChange={(v) => pickCategory((v as string | null) ?? '')}
              >
                <SelectTrigger
                  id="work-category"
                  className="w-full"
                  aria-invalid={Boolean(errors.workCategoryId) || undefined}
                >
                  <SelectValue
                    placeholder={
                      categories.length ? t('works.chooseCategory') : t('works.noCategoriesYet')
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError>{errors.workCategoryId}</FieldError>
            </Field>

            <Field data-invalid={Boolean(errors.doctorId) || undefined}>
              <FieldLabel htmlFor="work-doctor">{t('works.doctor')}</FieldLabel>
              <Select
                items={doctorItems}
                value={doctorId || null}
                onValueChange={(v) => setDoctorId((v as string | null) ?? '')}
              >
                <SelectTrigger
                  id="work-doctor"
                  className="w-full"
                  aria-invalid={Boolean(errors.doctorId) || undefined}
                >
                  <SelectValue
                    placeholder={doctors.length ? t('works.chooseDoctor') : t('works.noDoctorsYet')}
                  />
                </SelectTrigger>
                <SelectContent>
                  {doctors.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError>{errors.doctorId}</FieldError>
            </Field>

            <Field data-invalid={Boolean(errors.total) || undefined}>
              <FieldLabel htmlFor="work-total">{t('works.totalUsd')}</FieldLabel>
              <Input
                id="work-total"
                inputMode="decimal"
                dir="ltr"
                className="rtl:text-right"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                aria-invalid={Boolean(errors.total) || undefined}
              />
              {category ? (
                <FieldDescription>
                  {t('works.listPrice', { price: formatPrice(category.price, intl) })}
                </FieldDescription>
              ) : null}
              {isBelowPaid ? (
                <p role="status" className="text-sm text-sky-700 dark:text-sky-300">
                  {t('works.belowPaid', { paid: formatPrice(editing.paid, intl) })}
                </p>
              ) : null}
              <FieldError>{errors.total}</FieldError>
            </Field>
          </FieldGroup>

          {hasPayments ? (
            <p className="text-xs text-muted-foreground">{t('works.hasPayments')}</p>
          ) : null}

          <DialogFooter className="sm:justify-between">
            {editing && !hasPayments ? (
              confirmDelete ? (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isBusy}
                  onClick={() => remove(editing)}
                >
                  <Trash2 aria-hidden />
                  {t('common.confirmDelete')}
                </Button>
              ) : (
                <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                  <Trash2 aria-hidden />
                  {t('common.delete')}
                </Button>
              )
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={isBusy} onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={isBusy}>
                {editing ? t('common.save') : t('common.create')}
              </Button>
            </div>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
