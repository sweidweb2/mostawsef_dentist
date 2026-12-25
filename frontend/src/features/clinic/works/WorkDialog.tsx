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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { type Translate, useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import type { PatientOption } from '@/services/appointments'
import { createWork, deleteWork, updateWork, type Work, type WorkInput } from '@/services/works'

import { PatientPicker } from '../appointments/PatientPicker'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { FormDialogFooter } from '../components/FormDialogFooter'
import { useDoctors } from '../doctors/useDoctors'
import { useDialogAction } from '../hooks/useDialogAction'
import { formatPrice } from '../settings/price'
import { useWorkCategories } from '../settings/useWorkCategories'
import { useWorkCache } from './useWorkCache'
import { draftsOf, draftsTotal, emptyItem, type ItemDraft, parseItems } from './workItems'
import { WorkItemsField } from './WorkItemsField'

export type WorkDialogState =
  { mode: 'create'; patient?: PatientOption } | { mode: 'edit'; work: Work } | null

type FormField = 'patient' | 'doctorId' | 'items'

/** Built per language: the messages are what the form shows. */
const formSchema = (t: Translate) =>
  z.object({
    patient: z.custom<PatientOption>((v) => v !== null, t('works.errors.choosePatient')),
    doctorId: z.string().min(1, t('works.errors.chooseDoctor')),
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
  const { t, intl } = useI18n()
  const { doctors } = useDoctors()
  const { categories } = useWorkCategories()
  const syncCache = useWorkCache()

  const [patient, setPatient] = useState<PatientOption | null>(null)
  const [doctorId, setDoctorId] = useState('')
  const [items, setItems] = useState<ItemDraft[]>([])
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  /** A save that changes the total of a work with payments, waiting for confirmation. */
  const [pending, setPending] = useState<WorkInput | null>(null)
  const { isBusy, run } = useDialogAction(onClose, state)

  useEffect(() => {
    const work = state?.mode === 'edit' ? state.work : null
    setPatient(
      work ? toPatientOption(work) : state?.mode === 'create' ? (state.patient ?? null) : null,
    )
    setDoctorId(work?.doctorId ?? '')
    setItems(work ? draftsOf(work) : [emptyItem()])
    setErrors({})
    setPending(null)
  }, [state])

  if (!state) return <Dialog open={false} />

  const editing = state.mode === 'edit' ? state.work : null
  const isBelowPaid = editing !== null && draftsTotal(items) < editing.paid

  const doctorItems = Object.fromEntries(doctors.map((d) => [d.id, d.name]))
  // Inactive doctors can't be chosen; an edited work keeps its own.
  const doctorChoices = doctors.filter((d) => d.isActive || d.id === editing?.doctorId)

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parseForm(formSchema(t), { patient, doctorId })
    const parsedItems = parseItems(items, t, categories)
    const itemsError = 'error' in parsedItems ? parsedItems.error : undefined
    if (!parsed.success || itemsError) {
      setErrors({ ...(parsed.success ? {} : parsed.fieldErrors), items: itemsError })
      return
    }
    if ('error' in parsedItems) return
    const input: WorkInput = {
      patientId: parsed.data.patient.id,
      doctorId: parsed.data.doctorId,
      items: parsedItems.items,
    }
    // Money already taken: show what the new total does to the balance before saving.
    if (editing && editing.paymentCount > 0 && draftsTotal(items) !== editing.total) {
      setPending(input)
      return
    }
    save(input)
  }

  function save(input: WorkInput) {
    setPending(null)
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

  // Rows, not money: a fully refunded work (paid back to 0) still has its payments.
  const hasPayments = editing !== null && editing.paymentCount > 0

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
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
                    placeholder={
                      doctorChoices.length ? t('works.chooseDoctor') : t('works.noDoctorsYet')
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {doctorChoices.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError>{errors.doctorId}</FieldError>
            </Field>

            <WorkItemsField
              id="work-items"
              value={items}
              onChange={setItems}
              categories={categories}
              patientId={patient?.id}
              error={errors.items}
            />
            {isBelowPaid ? (
              <p role="status" className="text-sm text-action-info">
                {t('works.belowPaid', { paid: formatPrice(editing.paid, intl) })}
              </p>
            ) : null}
          </FieldGroup>

          {hasPayments ? (
            <p className="text-xs text-muted-foreground">{t('works.hasPayments')}</p>
          ) : null}

          <FormDialogFooter
            isEdit={editing !== null}
            onDelete={editing && !hasPayments ? () => remove(editing) : undefined}
            onCancel={onClose}
            isBusy={isBusy}
          />
        </Form>
      </DialogContent>

      {editing ? (
        <ConfirmDialog
          open={pending !== null}
          title={t('works.totalChange.title')}
          description={
            <dl className="grid grid-cols-[auto_auto] justify-start gap-x-4 gap-y-1 tabular-nums">
              <dt>{t('works.totalChange.oldTotal')}</dt>
              <dd>{formatPrice(editing.total, intl)}</dd>
              <dt>{t('works.totalChange.newTotal')}</dt>
              <dd className="font-medium text-foreground">
                {formatPrice(draftsTotal(items), intl)}
              </dd>
              <dt>{t('works.paid')}</dt>
              <dd>{formatPrice(editing.paid, intl)}</dd>
              <dt>
                {draftsTotal(items) < editing.paid ? t('works.refundDue') : t('works.leftToPay')}
              </dt>
              <dd className="font-medium text-foreground">
                {formatPrice(Math.abs(draftsTotal(items) - editing.paid), intl)}
              </dd>
            </dl>
          }
          confirmLabel={t('works.totalChange.confirm')}
          onConfirm={() => pending && save(pending)}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </Dialog>
  )
}
