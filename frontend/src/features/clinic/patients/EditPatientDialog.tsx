import { type FormEvent, useEffect, useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Form,
} from '@/components/forms'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { type Patient, type PatientBalance, updatePatient } from '@/services/patients'

import { FormDialogFooter } from '../components/FormDialogFooter'
import { useDialogAction } from '../hooks/useDialogAction'
import { formatPrice } from '../settings/price'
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
  /**
   * The patient to correct; null = closed. With their `balance` (the table row / details page),
   * deactivating a patient who still owes or is owed money shows how much.
   */
  patient: (Patient & { balance?: PatientBalance }) | null
  onClose: () => void
}

/**
 * Corrects a patient's details, or deactivates / reactivates them. Stays open (with the error)
 * when the server refuses.
 */
export function EditPatientDialog({ patient, onClose }: EditPatientDialogProps) {
  const { t, intl } = useI18n()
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
  const balance = patient.balance
  const deactivatesWithMoney =
    patient.isActive &&
    !isActive &&
    balance !== undefined &&
    (balance.due > 0 || balance.refund > 0)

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
            {deactivatesWithMoney ? (
              <Alert data-notice="deactivate-balance">
                <TriangleAlert aria-hidden />
                <AlertTitle>{t('patients.deactivateBalanceTitle')}</AlertTitle>
                <AlertDescription>
                  {t('patients.deactivateBalance', {
                    due: formatPrice(balance.due, intl),
                    refund: formatPrice(balance.refund, intl),
                  })}
                </AlertDescription>
              </Alert>
            ) : null}
          </FieldGroup>
          <FormDialogFooter isEdit onCancel={onClose} isBusy={isBusy} />
        </Form>
      </DialogContent>
    </Dialog>
  )
}
