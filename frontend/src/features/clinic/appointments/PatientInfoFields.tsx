import { type KeyboardEvent, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { type Translate, useI18n } from '@/i18n'
import { parseForm } from '@/lib/form'
import { queryKeys } from '@/lib/query'
import { getPatient, type Patient, updatePatient } from '@/services/patients'

import { useUnsavedChanges } from '../components/useUnsavedChanges'
import { PatientFields } from '../patients/PatientFields'
import {
  isBirthDateValid,
  type PatientFieldErrors,
  type PatientFieldsState,
  toPatientInput,
} from '../patients/patientForm'
import { clearAppointmentsCache } from './useAppointments'

/** Built per language: the messages are what the fields show. */
const patientSchema = (t: Translate) =>
  z.object({
    fullName: z
      .string()
      .trim()
      .min(1, t('appointments.errors.fullNameRequired'))
      .max(120, t('appointments.errors.nameTooLong')),
    fileNumber: z.string().trim().max(40),
    phone: z.string().max(40, t('appointments.errors.phoneTooLong')),
    motherName: z.string().max(120, t('appointments.errors.nameTooLong')),
    dateOfBirth: z
      .string()
      .refine((v) => isBirthDateValid(v), t('appointments.errors.birthDateFuture')),
    bloodType: z.string(),
  })

const toState = (patient: Patient): PatientFieldsState => ({
  fullName: patient.fullName,
  fileNumber: patient.fileNumber ?? '',
  phone: patient.phone ?? '',
  motherName: patient.motherName ?? '',
  dateOfBirth: patient.dateOfBirth ?? '',
  bloodType: patient.bloodType ?? '',
})

const sameFields = (a: PatientFieldsState, b: PatientFieldsState) =>
  JSON.stringify(a) === JSON.stringify(b)

/**
 * The chosen patient's own details, under the appointment's patient picker: they read like text
 * and are edited in place, with their own Save. Saving corrects the patient's record (not the
 * appointment), so it never goes through the appointment's Create / Save.
 *
 * Buttons here are `type="button"`: the fields sit inside the appointment's form.
 */
export function PatientInfoFields({ patientId }: { patientId: string }) {
  const { t, toastError } = useI18n()
  const queryClient = useQueryClient()
  const patient = useQuery({
    queryKey: queryKeys.patients.detail(patientId),
    queryFn: ({ signal }) => getPatient(patientId, signal),
  })
  const [saved, setSaved] = useState<PatientFieldsState | null>(null)
  const [form, setForm] = useState<PatientFieldsState | null>(null)
  const [errors, setErrors] = useState<PatientFieldErrors>({})
  const [isSaving, setIsSaving] = useState(false)

  // The patient's record arrived or changed (saved here, or elsewhere): show it, unless the user
  // is in the middle of editing it.
  const data = patient.data
  useEffect(() => {
    if (!data) return
    const next = toState(data)
    setSaved(next)
    setForm((current) => (current && saved && !sameFields(current, saved) ? current : next))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the record changes
  }, [data])

  const isDirty = form !== null && saved !== null && !sameFields(form, saved)
  // Unsaved patient edits count for the panel too: it asks before dropping them.
  useUnsavedChanges(isDirty)

  if (patient.isError) return null
  if (!form || !saved) return <Skeleton className="h-40 w-full" aria-hidden />

  const set = <K extends keyof PatientFieldsState>(key: K, value: PatientFieldsState[K]) =>
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))

  async function save() {
    if (!form) return
    const parsed = parseForm(patientSchema(t), form)
    if (!parsed.success) {
      setErrors(parsed.fieldErrors as PatientFieldErrors)
      return
    }
    setErrors({})
    setIsSaving(true)
    try {
      const next = await updatePatient(patientId, toPatientInput(form))
      queryClient.setQueryData(queryKeys.patients.detail(patientId), (old: typeof data) =>
        old ? { ...old, ...next } : old,
      )
      setSaved(toState(next))
      setForm(toState(next))
      // Names and file numbers show on the patients list, works, pickers and the calendar.
      clearAppointmentsCache()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.patients.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.works.all }),
      ])
      toast.success(t('appointments.patientInfo.saved'))
    } catch (error) {
      toastError(error, 'patients.saveFailed')
    } finally {
      setIsSaving(false)
    }
  }

  // Enter in a field saves the patient, never the appointment around it.
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    if (isDirty && !isSaving) void save()
  }

  return (
    <section
      aria-label={t('appointments.patientInfo.title')}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-3 rounded-lg border border-border p-3"
    >
      <h4 className="text-xs font-medium text-muted-foreground">
        {t('appointments.patientInfo.title')}
      </h4>
      {/* Read like text, framed on hover / focus (see `.inline-fields` in index.css). */}
      <div className="inline-fields grid grid-cols-2 gap-3">
        <PatientFields idPrefix="patient-info" value={form} onChange={set} errors={errors} />
      </div>
      {isDirty ? (
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSaving}
            onClick={() => {
              setForm(saved)
              setErrors({})
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button type="button" size="sm" disabled={isSaving} onClick={() => void save()}>
            {t('appointments.patientInfo.save')}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t('appointments.patientInfo.hint')}</p>
      )}
    </section>
  )
}
