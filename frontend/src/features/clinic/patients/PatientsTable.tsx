import { cn } from 'cn'
import { CalendarPlus, ChevronRight, Pencil, Users } from 'lucide-react'
import { Link } from 'react-router-dom'

import { TableBodyState } from '@/components/data-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/i18n'
import type { PatientListItem } from '@/services/patients'

import { NameAvatar } from '../components/NameAvatar'
import { BALANCE_TONE, patientBalanceOf } from '../works/balance'
import { PatientBalanceBadges } from '../works/PatientBalanceBadges'
import { ageFrom, formatDateKey } from './format'

const COLUMNS = 10
const SKELETON_ROWS = 8

type PatientsTableProps = {
  rows: PatientListItem[] | undefined
  isLoading: boolean
  /** The number shown on the first row (later pages go on counting: page 2 of 20 starts at 21). */
  firstNumber?: number
  /** Details page URL of a patient. */
  hrefFor: (patient: PatientListItem) => string
  /** Opens the details page (row click). The name cell is also a real link for keyboards. */
  onOpen: (patient: PatientListItem) => void
  /** Opens the appointments calendar with a new appointment for this patient (active only). */
  onSchedule: (patient: PatientListItem) => void
  /** Opens the edit dialog of this patient. */
  onEdit: (patient: PatientListItem) => void
}

export function PatientsTable({
  rows,
  isLoading,
  firstNumber = 1,
  hrefFor,
  onOpen,
  onSchedule,
  onEdit,
}: PatientsTableProps) {
  const { t, intl, formatNumber } = useI18n()
  const now = new Date()

  return (
    // A framed grid: an outer border and a line between columns.
    <div className="overflow-hidden rounded-lg border">
      <Table
        aria-label={t('patients.table')}
        aria-busy={isLoading}
        className="[&_td:not(:last-child)]:border-e [&_th:not(:last-child)]:border-e"
      >
        {/* A shaded band with quieter, smaller titles: the header reads apart from the rows. */}
        <TableHeader className="[&_th]:bg-muted/70 [&_th]:text-xs [&_th]:font-semibold [&_th]:text-muted-foreground">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-12 text-center">
              <span aria-hidden>#</span>
              <span className="sr-only">{t('patients.rowNumber')}</span>
            </TableHead>
            <TableHead>{t('patients.fileNo')}</TableHead>
            <TableHead>{t('patients.name')}</TableHead>
            <TableHead>{t('patients.phone')}</TableHead>
            <TableHead>{t('patients.age')}</TableHead>
            <TableHead className="text-end">{t('patients.visits')}</TableHead>
            <TableHead>{t('patients.lastVisit')}</TableHead>
            <TableHead className="w-8">
              <span className="sr-only">{t('patients.edit')}</span>
            </TableHead>
            <TableHead className="w-8">
              <span className="sr-only">{t('appointments.newAppointment')}</span>
            </TableHead>
            <TableHead className="w-8">
              <span className="sr-only">{t('common.open')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBodyState
          rows={rows}
          isLoading={isLoading}
          columns={COLUMNS}
          skeletonRows={SKELETON_ROWS}
          emptyIcon={Users}
          emptyText={t('patients.noMatch')}
        >
          {(items) =>
            items.map((patient, index) => {
              const age = ageFrom(patient.dateOfBirth, now)
              return (
                <TableRow
                  key={patient.id}
                  data-balance={patientBalanceOf(patient.balance)}
                  data-inactive={patient.isActive ? undefined : ''}
                  className={cn(
                    'cursor-pointer data-inactive:text-muted-foreground',
                    BALANCE_TONE[patientBalanceOf(patient.balance)].row,
                  )}
                  onClick={() => onOpen(patient)}
                >
                  <TableCell className="text-center text-xs text-muted-foreground tabular-nums">
                    {formatNumber(firstNumber + index)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {patient.fileNumber ? <bdi dir="ltr">{patient.fileNumber}</bdi> : '—'}
                  </TableCell>
                  <TableCell className="max-w-80 truncate font-medium">
                    <NameAvatar name={patient.fullName} className="me-2 inline-flex align-middle" />
                    <Link
                      to={hrefFor(patient)}
                      className="outline-none hover:underline focus-visible:underline"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {patient.fullName}
                    </Link>
                    {patient.isActive ? null : (
                      <Badge variant="secondary" className="ms-2">
                        {t('patients.inactive')}
                      </Badge>
                    )}
                    <PatientBalanceBadges balance={patient.balance} className="ms-2" />
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">
                    {patient.phone ? <bdi dir="ltr">{patient.phone}</bdi> : '—'}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {age === null ? '—' : formatNumber(age)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatNumber(patient.visitsCount)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateKey(patient.lastVisit, intl)}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('patients.editNamed', { name: patient.fullName })}
                      title={t('patients.editNamed', { name: patient.fullName })}
                      onClick={(event) => {
                        event.stopPropagation()
                        onEdit(patient)
                      }}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      // Inactive patients can't get new appointments until reactivated.
                      disabled={!patient.isActive}
                      aria-label={t('patients.schedule', { name: patient.fullName })}
                      title={t('patients.schedule', { name: patient.fullName })}
                      onClick={(event) => {
                        event.stopPropagation()
                        onSchedule(patient)
                      }}
                    >
                      <CalendarPlus aria-hidden />
                    </Button>
                  </TableCell>
                  <TableCell>
                    <ChevronRight
                      className="size-4 text-muted-foreground rtl:-scale-x-100"
                      aria-hidden
                    />
                  </TableCell>
                </TableRow>
              )
            })
          }
        </TableBodyState>
      </Table>
    </div>
  )
}
