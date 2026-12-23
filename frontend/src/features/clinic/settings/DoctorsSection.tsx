import { useState } from 'react'
import { Plus, Stethoscope } from 'lucide-react'

import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import { type Translate, useI18n } from '@/i18n'
import type { Doctor } from '@/services/doctors'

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
  const { t } = useI18n()
  const { doctors, isLoading, error, reload, create, update, remove } = useDoctors()
  const [dialog, setDialog] = useState<DoctorDialogState>(null)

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
                  onToggle: (d, isActive) =>
                    update(d.id, { name: d.name, phone: d.phone, isActive }),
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
    </>
  )
}
