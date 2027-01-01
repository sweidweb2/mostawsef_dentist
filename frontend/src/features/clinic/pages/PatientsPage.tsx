import { type ReactNode, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FilterX, RefreshCw } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'

import {
  DataTablePagination,
  type FilterOption,
  FilterSelect,
  SearchInput,
} from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { BirthDatePicker } from '@/components/ui/birth-date-picker'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useListSearchParams } from '@/hooks/useListSearchParams'
import { type Translate, useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import {
  listPatients,
  type PatientListItem,
  type PatientSort,
  type PatientStatus,
} from '@/services/patients'

import { CLINIC_PATHS, patientPath, type ScheduleForState } from '../paths'
import { EditPatientDialog } from '../patients/EditPatientDialog'
import { PatientsTable } from '../patients/PatientsTable'
import { dateSortOptions } from '../sortOptions'

const sortOptions = (t: Translate): FilterOption[] => [
  { value: 'name', label: t('patients.sortName') },
  { value: 'fileNumber', label: t('patients.sortFileNumber') },
  ...dateSortOptions(t),
]

const statusOptions = (t: Translate): FilterOption[] => [
  { value: 'active', label: t('patients.statusActive') },
  { value: 'inactive', label: t('patients.statusInactive') },
  { value: 'all', label: t('patients.statusAll') },
]

/** A visible caption over one lookup input (the wrapping `<label>` names the input). */
function LookupField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm">
      <span className="font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

/**
 * Clinic · Patients (public) — find a specific patient: full name + mother's name + phone + date
 * of birth, all combined (every filled field must match). Active patients unless the "Show"
 * filter says otherwise. Paginated; a row opens the patient, its pencil edits them in place.
 */
export function PatientsPage() {
  const { t } = useI18n()
  useDocumentTitle(t('patients.title'))
  const navigate = useNavigate()
  const location = useLocation()

  const { page, limit, get, update, reset, hasFilters } = useListSearchParams()
  const fullName = get('fullName')
  const motherName = get('motherName')
  const phone = get('phone')
  const dateOfBirth = get('dateOfBirth')
  const sort = (get('sort') as PatientSort | undefined) ?? 'name'
  const status = (get('status') as PatientStatus | undefined) ?? 'active'
  const hasLookup = Boolean(fullName || motherName || phone || dateOfBirth)

  const params = { page, limit, fullName, motherName, phone, dateOfBirth, sort, status }
  const patients = useQuery({
    queryKey: queryKeys.patients.list(params),
    queryFn: ({ signal }) => listPatients(params, signal),
    placeholderData: keepPreviousData,
  })
  const result = patients.data
  // A snapshot: a background refetch must not reset what is being typed.
  const [editing, setEditing] = useState<PatientListItem | null>(null)

  // The details page links back to this exact list (page + filters).
  const backState = { from: `${location.pathname}${location.search}` }
  const open = (patient: PatientListItem) => navigate(patientPath(patient.id), { state: backState })
  const schedule = ({ id, fullName, fileNumber, phone }: PatientListItem) =>
    navigate(CLINIC_PATHS.appointments, {
      state: { scheduleFor: { id, fullName, fileNumber, phone } } satisfies ScheduleForState,
    })

  return (
    <PageContainer>
      <PageHeader
        title={t('patients.title')}
        description={t('patients.description')}
        actions={
          <Button
            variant="outline"
            onClick={() => void patients.refetch()}
            disabled={patients.isFetching}
          >
            <RefreshCw aria-hidden className={patients.isFetching ? 'animate-spin' : undefined} />
            {t('common.refresh')}
          </Button>
        }
      />

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div
            role="search"
            aria-label={t('patients.find')}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <LookupField label={t('patients.fullName')}>
              <SearchInput
                label={t('patients.fullName')}
                placeholder={t('patients.fullNamePlaceholder')}
                value={fullName ?? ''}
                onChange={(value) => update({ fullName: value })}
              />
            </LookupField>
            <LookupField label={t('patients.motherName')}>
              <SearchInput
                label={t('patients.motherName')}
                placeholder={t('patients.motherNamePlaceholder')}
                value={motherName ?? ''}
                onChange={(value) => update({ motherName: value })}
              />
            </LookupField>
            <LookupField label={t('patients.phone')}>
              <SearchInput
                label={t('patients.phone')}
                placeholder={t('patients.phonePlaceholder')}
                value={phone ?? ''}
                onChange={(value) => update({ phone: value })}
              />
            </LookupField>
            <LookupField label={t('patients.dateOfBirth')}>
              <BirthDatePicker
                aria-label={t('patients.dateOfBirth')}
                value={dateOfBirth ?? ''}
                onChange={(value) => update({ dateOfBirth: value })}
              />
            </LookupField>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {hasLookup ? t('patients.matchingHint') : t('patients.emptyHint')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <FilterSelect
                label={t('patients.statusFilter')}
                value={status}
                allLabel={null}
                options={statusOptions(t)}
                onChange={(value) => update({ status: value === 'active' ? undefined : value })}
              />
              <FilterSelect
                label={t('common.sort')}
                value={sort}
                allLabel={null}
                options={sortOptions(t)}
                onChange={(value) => update({ sort: value === 'name' ? undefined : value })}
              />
              {hasFilters ? (
                <Button variant="ghost" onClick={reset}>
                  <FilterX aria-hidden />
                  {t('common.clear')}
                </Button>
              ) : null}
            </div>
          </div>

          <AsyncState
            error={patients.isError && !result ? patients.error : undefined}
            onRetry={() => void patients.refetch()}
          >
            <PatientsTable
              rows={result?.data}
              isLoading={patients.isFetching}
              firstNumber={(page - 1) * limit + 1}
              hrefFor={(patient) => patientPath(patient.id)}
              onOpen={open}
              onSchedule={schedule}
              onEdit={setEditing}
            />
            {result ? (
              <DataTablePagination
                page={page}
                limit={limit}
                total={result.meta.total}
                onPageChange={(next) => update({ page: next })}
                onLimitChange={(next) => update({ limit: next })}
              />
            ) : null}
          </AsyncState>
        </CardContent>
      </Card>
      <EditPatientDialog patient={editing} onClose={() => setEditing(null)} />
    </PageContainer>
  )
}
