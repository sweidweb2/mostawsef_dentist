import { CalendarX } from 'lucide-react'

import { TableBodyState } from '@/components/data-table'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/i18n'
import type { AppointmentStatus } from '@/services/appointments'
import type { PatientVisit } from '@/services/patients'

import { STATUS_META } from '../appointments/status'
import { formatDateKey } from './format'

const COLUMNS = 5
const SKELETON_ROWS = 4

export function VisitStatusBadge({ status }: { status: AppointmentStatus }) {
  const { t } = useI18n()
  const { color } = STATUS_META[status]
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: color }} />
      {t(`appointmentStatus.${status}`)}
    </span>
  )
}

type PatientVisitsTableProps = {
  rows: PatientVisit[] | undefined
  isLoading: boolean
}

export function PatientVisitsTable({ rows, isLoading }: PatientVisitsTableProps) {
  const { t, intl } = useI18n()
  return (
    <Table aria-label={t('patients.visits')} aria-busy={isLoading}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('patients.date')}</TableHead>
          <TableHead>{t('patients.time')}</TableHead>
          <TableHead>{t('patients.doctor')}</TableHead>
          <TableHead>{t('patients.status')}</TableHead>
          <TableHead>{t('patients.notes')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBodyState
        rows={rows}
        isLoading={isLoading}
        columns={COLUMNS}
        skeletonRows={SKELETON_ROWS}
        emptyIcon={CalendarX}
        emptyText={t('patients.noVisits')}
        emptyClassName="h-28"
      >
        {(items) =>
          items.map((visit) => (
            <TableRow key={visit.id}>
              <TableCell className="tabular-nums">{formatDateKey(visit.date, intl)}</TableCell>
              <TableCell className="text-muted-foreground tabular-nums">
                <bdi dir="ltr">
                  {visit.startTime}–{visit.endTime}
                </bdi>
              </TableCell>
              <TableCell>{visit.doctor.name}</TableCell>
              <TableCell>
                <VisitStatusBadge status={visit.status} />
              </TableCell>
              <TableCell
                className="max-w-80 truncate text-muted-foreground"
                dir="auto"
                title={visit.notes ?? undefined}
              >
                {visit.notes ?? '—'}
              </TableCell>
            </TableRow>
          ))
        }
      </TableBodyState>
    </Table>
  )
}
