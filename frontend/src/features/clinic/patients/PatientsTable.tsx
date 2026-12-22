import { cn } from 'cn'
import { ChevronRight, Users } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Badge } from '@/components/ui/badge'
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
import type { PatientListItem } from '@/services/patients'

import { BLOOD_TYPE_LABELS } from '../appointments/bloodTypes'
import { BALANCE_TONE, patientBalanceOf } from '../works/balance'
import { PatientBalanceBadges } from '../works/PatientBalanceBadges'
import { ageFrom, formatDateKey } from './format'

const COLUMNS = 8
const SKELETON_ROWS = 8

type PatientsTableProps = {
  rows: PatientListItem[] | undefined
  isLoading: boolean
  /** Details page URL of a patient. */
  hrefFor: (patient: PatientListItem) => string
  /** Opens the details page (row click). The name cell is also a real link for keyboards. */
  onOpen: (patient: PatientListItem) => void
}

export function PatientsTable({ rows, isLoading, hrefFor, onOpen }: PatientsTableProps) {
  const { t, intl, formatNumber } = useI18n()
  const now = new Date()

  return (
    <Table aria-label={t('patients.table')} aria-busy={isLoading}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('patients.fileNo')}</TableHead>
          <TableHead>{t('patients.name')}</TableHead>
          <TableHead>{t('patients.phone')}</TableHead>
          <TableHead>{t('patients.age')}</TableHead>
          <TableHead>{t('patients.blood')}</TableHead>
          <TableHead className="text-end">{t('patients.visits')}</TableHead>
          <TableHead>{t('patients.lastVisit')}</TableHead>
          <TableHead className="w-8">
            <span className="sr-only">{t('common.open')}</span>
          </TableHead>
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
            <TableCell colSpan={COLUMNS} className="h-32 text-center text-muted-foreground">
              <Users className="mx-auto mb-2 size-6" aria-hidden />
              {t('patients.noMatch')}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((patient) => {
            const age = ageFrom(patient.dateOfBirth, now)
            return (
              <TableRow
                key={patient.id}
                data-balance={patientBalanceOf(patient.balance)}
                className={cn(
                  'cursor-pointer',
                  BALANCE_TONE[patientBalanceOf(patient.balance)].row,
                )}
                onClick={() => onOpen(patient)}
              >
                <TableCell className="font-mono text-xs">
                  <bdi dir="ltr">{patient.fileNumber}</bdi>
                </TableCell>
                <TableCell className="max-w-80 truncate font-medium">
                  <Link
                    to={hrefFor(patient)}
                    className="outline-none hover:underline focus-visible:underline"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {patient.fullName}
                  </Link>
                  <PatientBalanceBadges balance={patient.balance} className="ms-2" />
                </TableCell>
                <TableCell className="text-muted-foreground tabular-nums">
                  {patient.phone ? <bdi dir="ltr">{patient.phone}</bdi> : '—'}
                </TableCell>
                <TableCell className="tabular-nums">
                  {age === null ? '—' : formatNumber(age)}
                </TableCell>
                <TableCell>
                  {patient.bloodType ? (
                    <Badge variant="outline">
                      <bdi dir="ltr">{BLOOD_TYPE_LABELS[patient.bloodType]}</bdi>
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-end tabular-nums">
                  {formatNumber(patient.visitsCount)}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDateKey(patient.lastVisit, intl)}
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
        )}
      </TableBody>
    </Table>
  )
}
