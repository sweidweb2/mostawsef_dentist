import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { deletePatient, type PatientDetails } from '@/services/patients'

import { HoldToDeleteDialog } from '../components/HoldToDeleteDialog'

/**
 * Deletes a patient for good with everything that is theirs (works, payments, appointments) after
 * the typed word and the held button. Every list that could show their data reloads.
 */
export function DeletePatientDialog({
  patient,
  open,
  onClose,
  onDeleted,
}: {
  patient: PatientDetails
  open: boolean
  onClose: () => void
  onDeleted: () => void
}) {
  const { t, toastError } = useI18n()
  const queryClient = useQueryClient()
  const [isBusy, setIsBusy] = useState(false)

  async function remove() {
    setIsBusy(true)
    try {
      await deletePatient(patient.id)
      toast.success(t('patients.deleted'))
      onDeleted()
      // Stale, not refetched now: this page's own queries would only 404. Whatever opens next
      // loads afresh.
      queryClient.removeQueries({ queryKey: queryKeys.patients.detail(patient.id) })
      for (const group of [
        queryKeys.patients.all,
        queryKeys.works.all,
        queryKeys.appointments.all,
        queryKeys.visits.all,
        queryKeys.accounting.all,
        queryKeys.doctors.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey: group, refetchType: 'none' })
      }
    } catch (error) {
      toastError(error, 'patients.deleteFailed')
      onClose()
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <HoldToDeleteDialog
      open={open}
      title={t('patients.deleteConfirm.title', { name: patient.fullName })}
      description={
        <span className="flex flex-col gap-2">
          <span>{t('patients.deleteConfirm.intro')}</span>
          <span className="flex flex-col gap-1 font-medium text-foreground">
            <span>
              {t('patients.deleteConfirm.appointments', { count: String(patient.visits.total) })}
            </span>
            <span>{t('patients.deleteConfirm.works')}</span>
          </span>
          <span>{t('patients.deleteConfirm.settled')}</span>
        </span>
      }
      confirmLabel={t('patients.deleteConfirm.confirm')}
      isBusy={isBusy}
      onConfirm={() => void remove()}
      onCancel={onClose}
    />
  )
}
