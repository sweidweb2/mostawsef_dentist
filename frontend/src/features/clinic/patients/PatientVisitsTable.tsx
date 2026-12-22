import { CalendarX } from 'lucide-react'

import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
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
      <TableBody className={isLoading && rows ? 'opacity-60 transition-opacity' : undefined}>
        {!rows ? (
          Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <TableRow key={i}>
              <TableCell colSpan={COLUMNS}>
                <Skeleton className="h-6 w-full" />
              </TableCell>
            </TableRow>
          ))
        ) : rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={COLUMNS} className="h-28 text-center text-muted-foreground">
              <CalendarX className="mx-auto mb-2 size-6" aria-hidden />
              {t('patients.noVisits')}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((visit) => (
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
        )}
      </TableBody>
    </Table>
  )
}
