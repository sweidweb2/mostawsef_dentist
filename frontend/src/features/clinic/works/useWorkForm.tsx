import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { z } from 'zod'

import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/forms'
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
import { deleteWork, type Work, type WorkInput } from '@/services/works'

import { PatientPicker } from '../appointments/PatientPicker'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { useDoctors } from '../doctors/useDoctors'
import { formatPrice } from '../settings/price'
import { useWorkCategories } from '../settings/useWorkCategories'
import type { TeethRequest } from '../teeth/TeethDialog'
import { useWorkCache } from './useWorkCache'
import { draftsOf, draftsTotal, emptyItem, type ItemDraft, parseItems } from './workItems'
import { WorkItemsField } from './WorkItemsField'

/** What the form edits: a new work (maybe for a chosen patient) or a saved one. */
export type WorkFormTarget =
  { kind: 'create'; patient?: PatientOption | null } | { kind: 'edit'; work: Work }

type FormField = 'patient' | 'doctorId' | 'items'

/** Built per language: the messages are what the form shows. */
const peopleSchema = (t: Translate) =>
  z.object({
    patient: z.custom<PatientOption>((v) => v !== null, t('works.errors.choosePatient')),
    doctorId: z.string().min(1, t('works.errors.chooseDoctor')),
  })

const toPatientOption = (work: Work): PatientOption => ({ ...work.patient, phone: null })

export type UseWorkFormOptions = {
  target: WorkFormTarget
  /**
   * The work's patient and doctor are fixed (an appointment's): shown, not chosen. Without it the
   * form picks both.
   */
  fixed?: { patient: PatientOption; doctor: { id: string; name: string } }
  /** Writes the work (create or update, or through an appointment); answers the saved work. */
  save: (input: WorkInput) => Promise<Work>
  onSaved: (work: Work) => void
  /** Enables Delete on a saved work; called once the work is gone. */
  onDeleted?: (work: Work) => void
  /** Prefix of the fields' ids (one form per screen). */
  idPrefix: string
  /** Opens a row's tooth chart in the host (a side-panel step) instead of a dialog. */
  onPickTeeth?: (request: TeethRequest) => void
  /** Reopening with another target starts the form afresh. */
  resetKey: unknown
}

/**
 * A work's create / edit form, whatever hosts it (the patient page's dialog, a step of the
 * appointment panel): its fields, the save (with the "total changes a paid work" confirmation)
 * and the delete, which removes the work with its payments and links after a confirmation that
 * says what goes. The host lays out `fields`, the actions and `confirmations`.
 */
export function useWorkForm({
  target,
  fixed,
  save,
  onSaved,
  onDeleted,
  idPrefix,
  onPickTeeth,
  resetKey,
}: UseWorkFormOptions) {
  const { t, intl, toastError } = useI18n()
  const { doctors } = useDoctors()
  const { categories } = useWorkCategories()
  const syncCache = useWorkCache()
  const editing = target.kind === 'edit' ? target.work : null

  const initialPatient =
    fixed?.patient ??
    (editing
      ? toPatientOption(editing)
      : target.kind === 'create'
        ? (target.patient ?? null)
        : null)
  const [patient, setPatient] = useState<PatientOption | null>(initialPatient)
  const [doctorId, setDoctorId] = useState(fixed?.doctor.id ?? editing?.doctorId ?? '')
  const [items, setItems] = useState<ItemDraft[]>(() =>
    editing ? draftsOf(editing) : [emptyItem()],
  )
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  /** A save that changes the total of a work with payments, waiting for confirmation. */
  const [pending, setPending] = useState<WorkInput | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isBusy, setIsBusy] = useState(false)

  // Another work (or a reopened form): start afresh.
  useEffect(() => {
    setPatient(initialPatient)
    setDoctorId(fixed?.doctor.id ?? editing?.doctorId ?? '')
    setItems(editing ? draftsOf(editing) : [emptyItem()])
    setErrors({})
    setPending(null)
    setIsDeleting(false)
    setIsBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the host reopens it
  }, [resetKey])

  const total = draftsTotal(items)
  const isBelowPaid = editing !== null && total < editing.paid
  const initialItems = JSON.stringify(editing ? draftsOf(editing) : [emptyItem()])
  const isDirty =
    JSON.stringify(items) !== initialItems ||
    (!fixed && (patient?.id ?? null) !== (initialPatient?.id ?? null)) ||
    (!fixed && doctorId !== (editing?.doctorId ?? ''))

  async function write(input: WorkInput) {
    setPending(null)
    setIsBusy(true)
    try {
      onSaved(await save(input))
    } catch (error) {
      toastError(error, 'works.toast.saveFailed')
    } finally {
      setIsBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    const parsed = parseForm(peopleSchema(t), { patient, doctorId })
    const parsedItems = parseItems(items, t)
    const itemsError = 'error' in parsedItems ? parsedItems.error : undefined
    if (!parsed.success || itemsError) {
      setErrors({ ...(parsed.success ? {} : parsed.fieldErrors), items: itemsError })
      return
    }
    if ('error' in parsedItems) return
    setErrors({})
    const input: WorkInput = {
      patientId: parsed.data.patient.id,
      doctorId: parsed.data.doctorId,
      items: parsedItems.items,
    }
    // Money already taken: show what the new total does to the balance before saving.
    if (editing && editing.paymentCount > 0 && total !== editing.total) {
      setPending(input)
      return
    }
    void write(input)
  }

  async function remove() {
    if (!editing) return
    setIsDeleting(false)
    setIsBusy(true)
    try {
      await deleteWork(editing.id, editing)
      syncCache(undefined, editing.id)
      onDeleted?.(editing)
    } catch (error) {
      // Payments changed since (another window): reload the work so the next try shows them.
      syncCache()
      toastError(error, 'works.toast.deleteFailed')
      setIsBusy(false)
    }
  }

  const doctorItems = Object.fromEntries(doctors.map((d) => [d.id, d.name]))
  // Inactive doctors can't be chosen; an edited work keeps its own.
  const doctorChoices = doctors.filter((d) => d.isActive || d.id === editing?.doctorId)
  const money = (n: number) => formatPrice(n, intl)
  const id = (field: string) => `${idPrefix}-${field}`

  const fields: ReactNode = (
    <FieldGroup>
      {fixed ? (
        <p className="text-sm text-muted-foreground">
          {t('works.fixedPeople', { patient: fixed.patient.fullName, doctor: fixed.doctor.name })}
        </p>
      ) : (
        <>
          <Field data-invalid={Boolean(errors.patient) || undefined}>
            <FieldLabel htmlFor={id('patient')}>{t('works.patient')}</FieldLabel>
            <PatientPicker
              id={id('patient')}
              value={patient}
              onChange={setPatient}
              invalid={Boolean(errors.patient)}
            />
            <FieldError>{errors.patient}</FieldError>
          </Field>

          <Field data-invalid={Boolean(errors.doctorId) || undefined}>
            <FieldLabel htmlFor={id('doctor')}>{t('works.doctor')}</FieldLabel>
            <Select
              items={doctorItems}
              value={doctorId || null}
              onValueChange={(v) => setDoctorId((v as string | null) ?? '')}
            >
              <SelectTrigger
                id={id('doctor')}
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
        </>
      )}

      <WorkItemsField
        id={id('items')}
        value={items}
        onChange={setItems}
        categories={categories}
        patientId={patient?.id}
        error={errors.items}
        onPickTeeth={onPickTeeth}
      />
      {isBelowPaid ? (
        <p role="status" className="text-sm text-action-info">
          {t('works.belowPaid', { paid: money(editing.paid) })}
        </p>
      ) : null}
      {editing && editing.paymentCount > 0 ? (
        <p className="text-xs text-muted-foreground">{t('works.hasPayments')}</p>
      ) : null}
    </FieldGroup>
  )

  const confirmations: ReactNode = editing ? (
    <>
      <ConfirmDialog
        open={pending !== null}
        title={t('works.totalChange.title')}
        description={
          <dl className="grid grid-cols-[auto_auto] justify-start gap-x-4 gap-y-1 tabular-nums">
            <dt>{t('works.totalChange.oldTotal')}</dt>
            <dd>{money(editing.total)}</dd>
            <dt>{t('works.totalChange.newTotal')}</dt>
            <dd className="font-medium text-foreground">{money(total)}</dd>
            <dt>{t('works.paid')}</dt>
            <dd>{money(editing.paid)}</dd>
            <dt>{total < editing.paid ? t('works.refundDue') : t('works.leftToPay')}</dt>
            <dd className="font-medium text-foreground">{money(Math.abs(total - editing.paid))}</dd>
          </dl>
        }
        confirmLabel={t('works.totalChange.confirm')}
        onConfirm={() => pending && void write(pending)}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={isDeleting}
        destructive
        title={t('works.deleteConfirm.title')}
        description={
          <span className="flex flex-col gap-2">
            <span>{t('works.deleteConfirm.intro')}</span>
            {editing.paymentCount > 0 ? (
              <span className="font-medium text-foreground">
                {t('works.deleteConfirm.payments', {
                  count: String(editing.paymentCount),
                  amount: money(editing.paid),
                })}
              </span>
            ) : null}
            {editing.appointmentCount > 0 ? (
              <span className="font-medium text-foreground">
                {t('works.deleteConfirm.appointments', {
                  count: String(editing.appointmentCount),
                })}
              </span>
            ) : null}
            {editing.paymentCount > 0 ? <span>{t('works.deleteConfirm.settled')}</span> : null}
          </span>
        }
        confirmLabel={t('works.deleteConfirm.confirm')}
        onConfirm={() => void remove()}
        onCancel={() => setIsDeleting(false)}
      />
    </>
  ) : null

  return {
    fields,
    confirmations,
    submit,
    isBusy,
    isDirty,
    isEdit: editing !== null,
    /** Opens the delete confirmation (only for a saved work when the host allows deleting). */
    requestDelete: editing && onDeleted ? () => setIsDeleting(true) : undefined,
  }
}
