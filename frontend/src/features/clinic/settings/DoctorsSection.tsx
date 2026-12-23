import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, Stethoscope } from 'lucide-react'

import { AsyncState } from '@/components/feedback'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import { type Translate, useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { type Doctor, getDoctorUpcoming, updateDoctor } from '@/services/doctors'

import { DoctorDialog, type DoctorDialogState } from '../doctors/DoctorDialog'
import { useDoctors } from '../doctors/useDoctors'
import { SettingsSection } from './SettingsSection'
import { type SplitTableColumn, SplitTables } from './SplitTables'

const doctorColumns = (t: Translate): SplitTableColumn<Doctor>[] => [
  { header: t('doctors.name'), cell: (d) => d.name, dirAuto: true },
  {
    header: t('doctors.phone'),
    className: 'w-36 text-center tabular-nums',
    cell: (d) =>
      d.phone ? <bdi dir="ltr">{d.phone}</bdi> : <span className="text-muted-foreground">—</span>,
  },
]

/** Settings · Doctors — add, edit and delete the clinic's doctors. */
export function DoctorsSection() {
  const { t, toastError } = useI18n()
  const queryClient = useQueryClient()
  const { doctors, isLoading, error, reload, create, update, remove } = useDoctors()
  const [dialog, setDialog] = useState<DoctorDialogState>(null)
  /** A doctor being deactivated who still has upcoming appointments: confirm deleting them. */
  const [deactivating, setDeactivating] = useState<{ doctor: Doctor; count: number } | null>(
    null,
  )
  const [isDeactivating, setIsDeactivating] = useState(false)

  async function toggle(doctor: Doctor, isActive: boolean) {
    if (!isActive) {
      const count = await getDoctorUpcoming(doctor.id)
      if (count > 0) {
        setDeactivating({ doctor, count })
        return
      }
    }
    await update(doctor.id, { name: doctor.name, phone: doctor.phone, isActive })
  }

  async function confirmDeactivate(doctor: Doctor) {
    setIsDeactivating(true)
    try {
      await updateDoctor(doctor.id, { isActive: false, deleteUpcoming: true })
      setDeactivating(null)
      // Appointments were deleted: patients' next visits, links and stats change too.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.doctors.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.patients.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.visits.all }),
      ])
    } catch (failure) {
      toastError(failure, 'settings.table.toggleFailed')
    } finally {
      setIsDeactivating(false)
    }
  }

  return (
    <>
      <SettingsSection
        id="doctors"
        title={t('settings.doctors.title')}
        description={t('settings.doctors.description')}
        action={
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <Plus aria-hidden />
            {t('doctors.newDoctor')}
          </Button>
        }
      >
        <CardContent>
          <AsyncState isLoading={isLoading} error={error} onRetry={reload}>
            {doctors.length > 0 ? (
              <p className="mb-3 text-xs text-muted-foreground">{t('settings.table.activeHint')}</p>
            ) : null}
            {doctors.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <Stethoscope className="size-8 text-muted-foreground" aria-hidden />
                <p className="text-sm text-muted-foreground">{t('doctors.empty')}</p>
              </div>
            ) : (
              <SplitTables
                label={t('doctors.list')}
                items={doctors}
                getKey={(d) => d.id}
                getName={(d) => d.name}
                columns={doctorColumns(t)}
                onEdit={(doctor) => setDialog({ mode: 'edit', doctor })}
                active={{
                  isActive: (d) => d.isActive,
                  onToggle: toggle,
                }}
              />
            )}
          </AsyncState>
        </CardContent>
      </SettingsSection>

      <DoctorDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onSubmit={(input) =>
          dialog?.mode === 'edit' ? update(dialog.doctor.id, input) : create(input)
        }
        onDelete={remove}
      />

      <AlertDialog
        open={deactivating !== null}
        onOpenChange={(open) => !open && !isDeactivating && setDeactivating(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.doctors.deactivateTitle', { name: deactivating?.doctor.name ?? '' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.doctors.deactivateWarning', {
                name: deactivating?.doctor.name ?? '',
                count: deactivating?.count ?? 0,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeactivating}>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isDeactivating || !deactivating}
              onClick={() => deactivating && void confirmDeactivate(deactivating.doctor)}
            >
              {t('settings.doctors.deactivateConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
