import { type FormEvent, useEffect, useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Form,
} from '@/components/forms'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { type FieldErrors, parseForm } from '@/lib/form'
import { queryKeys } from '@/lib/query'
import { type Patient, updatePatient } from '@/services/patients'

import { FormDialogFooter } from '../components/FormDialogFooter'
import { useDialogAction } from '../hooks/useDialogAction'
import { PatientFields } from './PatientFields'
import {
  type PatientFieldErrors,
  patientFieldsOf,
  patientFieldsSchema,
  type PatientFieldsState,
  toPatientInput,
} from './patientForm'

type FormField = keyof PatientFieldErrors

type EditPatientDialogProps = {
  /** The patient to correct; null = closed. */
  patient: Patient | null
  onClose: () => void
}

/**
 * Corrects a patient's details, or deactivates / reactivates them. Stays open (with the error)
 * when the server refuses.
 */
export function EditPatientDialog({ patient, onClose }: EditPatientDialogProps) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<PatientFieldsState | null>(null)
  const [isActive, setIsActive] = useState(true)
  const [errors, setErrors] = useState<FieldErrors<FormField>>({})
  const { isBusy, run } = useDialogAction(onClose, patient)
  const activeId = useId()

  useEffect(() => {
    setForm(patient ? patientFieldsOf(patient) : null)
    setIsActive(patient?.isActive ?? true)
    setErrors({})
  }, [patient])

  if (!patient || !form) return <Dialog open={false} />

  const set = <K extends keyof PatientFieldsState>(key: K, value: PatientFieldsState[K]) =>
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!patient || !form) return
    const parsed = parseForm(patientFieldsSchema(t), form)
    if (!parsed.success) {
      setErrors(parsed.fieldErrors)
      return
    }
    const id = patient.id
    // The flag is sent only when it changed, so the activity log shows real (de)activations.
    const activeChange = isActive === patient.isActive ? {} : { isActive }
    void run(async () => {
      await updatePatient(id, { ...toPatientInput(form), ...activeChange })
      // Names, file numbers and the active flag show on the patients list, works and pickers too.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.patients.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.works.all }),
      ])
    }, 'patients.saveFailed')
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('patients.editTitle')}</DialogTitle>
          <DialogDescription>{t('patients.editDescription')}</DialogDescription>
        </DialogHeader>

        <Form onSubmit={submit} noValidate className="gap-4">
          <FieldGroup>
            <div className="grid grid-cols-2 gap-3">
              <PatientFields
                idPrefix="edit-patient"
                value={form}
                onChange={set}
                errors={errors}
                autoFocus
              />
            </div>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={activeId}>{t('patients.active')}</FieldLabel>
                <FieldDescription>{t('patients.activeHint')}</FieldDescription>
              </FieldContent>
              <Switch id={activeId} checked={isActive} onCheckedChange={setIsActive} />
            </Field>
          </FieldGroup>
          <FormDialogFooter isEdit onCancel={onClose} isBusy={isBusy} />
        </Form>
      </DialogContent>
    </Dialog>
  )
}
