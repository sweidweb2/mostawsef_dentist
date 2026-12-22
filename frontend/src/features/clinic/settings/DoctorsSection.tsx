import { useState } from 'react'
import { Plus, Stethoscope } from 'lucide-react'

import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import type { Doctor } from '@/services/doctors'

import { DoctorDialog, type DoctorDialogState } from '../doctors/DoctorDialog'
import { useDoctors } from '../doctors/useDoctors'
import { type SplitTableColumn, SplitTables } from './SplitTables'

const DOCTOR_COLUMNS: SplitTableColumn<Doctor>[] = [
  { header: 'Name', cell: (d) => d.name, dirAuto: true },
  {
    header: 'Phone',
    className: 'w-36 text-center tabular-nums',
    cell: (d) => d.phone ?? <span className="text-muted-foreground">—</span>,
  },
]

/** Settings · Doctors — add, edit and delete the clinic's doctors. */
export function DoctorsSection() {
  const { doctors, isLoading, error, reload, create, update, remove } = useDoctors()
  const [dialog, setDialog] = useState<DoctorDialogState>(null)

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Doctors</h2>
        </CardTitle>
        <CardDescription>
          The clinic's doctors, as offered in appointments and works.
        </CardDescription>
        <CardAction>
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <Plus aria-hidden />
            New doctor
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent>
        <AsyncState isLoading={isLoading} error={error} onRetry={reload}>
          {doctors.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <Stethoscope className="size-8 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">No doctors yet.</p>
            </div>
          ) : (
            <SplitTables
              label="Doctors"
              items={doctors}
              getKey={(d) => d.id}
              getName={(d) => d.name}
              columns={DOCTOR_COLUMNS}
              onEdit={(doctor) => setDialog({ mode: 'edit', doctor })}
            />
          )}
        </AsyncState>
      </CardContent>

      <DoctorDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onSubmit={(input) =>
          dialog?.mode === 'edit' ? update(dialog.doctor.id, input) : create(input)
        }
        onDelete={remove}
      />
    </Card>
  )
}
