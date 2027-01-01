import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import {
  ArrowLeft,
  CalendarCheck,
  CalendarClock,
  CalendarX,
  ClipboardList,
  FilterX,
  History,
  type LucideIcon,
  Pencil,
  Smile,
  Trash2,
  UserRound,
  UserX,
} from 'lucide-react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import {
  DataTablePagination,
  DetailList,
  type FilterOption,
  FilterSelect,
  StatCard,
} from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useListSearchParams } from '@/hooks/useListSearchParams'
import { type Translate, useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { ApiError } from '@/services/api'
import type { AppointmentStatus } from '@/services/appointments'
import { getPatient, listPatientVisits, type PatientDetails } from '@/services/patients'

import { BLOOD_TYPE_LABELS } from '../appointments/bloodTypes'
import { STATUS_ORDER } from '../appointments/status'
import { CLINIC_PATHS } from '../paths'
import { DeletePatientDialog } from '../patients/DeletePatientDialog'
import { EditPatientDialog } from '../patients/EditPatientDialog'
import { ageFrom, formatDateKey, formatTimestampDay } from '../patients/format'
import { PatientVisitsTable } from '../patients/PatientVisitsTable'
import { useDoctorOptions } from '../patients/useDoctorOptions'
import { formatPrice } from '../settings/price'
import { dateSortOptions } from '../sortOptions'
import { PatientTeeth } from '../teeth/PatientTeeth'
import { BALANCE_TONE, patientBalanceOf } from '../works/balance'
import { PatientBalanceBadges } from '../works/PatientBalanceBadges'
import { PatientDuePayments } from '../works/PatientDuePayments'
import { PatientWorks } from '../works/PatientWorks'

const statusOptions = (t: Translate): FilterOption[] =>
  STATUS_ORDER.map((value) => ({ value, label: t(`appointmentStatus.${value}`) }))

/** The details page's sections, one tab each (`?tab=`; no param = the overview). */
const TABS = [
  { value: 'overview', icon: UserRound },
  { value: 'works', icon: ClipboardList },
  { value: 'teeth', icon: Smile },
  { value: 'visits', icon: History },
] as const satisfies readonly { value: string; icon: LucideIcon }[]

type PatientTab = (typeof TABS)[number]['value']

const isPatientTab = (value: string | null): value is PatientTab =>
  TABS.some((tab) => tab.value === value)

/**
 * The open tab, kept in the URL so a reload or the back button returns to it. Switching replaces
 * the history entry (the back button still leads to the list) and keeps the visits filters and
 * the router state (the list to go back to).
 */
function usePatientTab() {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const raw = params.get('tab')
  const tab: PatientTab = isPatientTab(raw) ? raw : 'overview'
  const setTab = (next: PatientTab) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev)
        if (next === 'overview') out.delete('tab')
        else out.set('tab', next)
        return out
      },
      { replace: true, state },
    )
  return [tab, setTab] as const
}

/**
 * Clinic · Patient details (public) — one tab per section: overview (visit summary + main info),
 * works, teeth and visits. A tab's data loads when it is first opened.
 */
export function PatientDetailsPage() {
  const { t } = useI18n()
  const { patientId = '' } = useParams()
  const location = useLocation()
  // Back to the list the user came from (its page + filters), else the plain list. Read once:
  // changing the visits filters rewrites the URL and drops the router state.
  const [backTo] = useState(
    () => (location.state as { from?: string } | null)?.from ?? CLINIC_PATHS.patients,
  )

  const patient = useQuery({
    queryKey: queryKeys.patients.detail(patientId),
    queryFn: ({ signal }) => getPatient(patientId, signal),
  })
  const details = patient.data
  // A snapshot: a background refetch must not reset what is being typed.
  const [editing, setEditing] = useState<PatientDetails | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const navigate = useNavigate()
  const [tab, setTab] = usePatientTab()
  useDocumentTitle(details?.fullName ?? t('patients.patient'))

  const backLink = (
    <Link to={backTo} className={buttonVariants({ variant: 'outline' })}>
      <ArrowLeft aria-hidden className="rtl:-scale-x-100" />
      {t('patients.allPatients')}
    </Link>
  )

  if (patient.isError && patient.error instanceof ApiError && patient.error.status === 404) {
    return (
      <PageContainer>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <UserX className="size-8 text-muted-foreground" aria-hidden />
            <p className="font-medium">{t('patients.notFound')}</p>
            <p className="text-sm text-muted-foreground">{t('patients.notFoundHint')}</p>
            {backLink}
          </CardContent>
        </Card>
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <PageHeader
        title={
          details ? (
            <span className="flex flex-wrap items-center gap-2">
              {details.fullName}
              {details.fileNumber && (
                <Badge variant="outline" className="font-mono">
                  <bdi dir="ltr">{details.fileNumber}</bdi>
                </Badge>
              )}
              {details.isActive ? null : (
                <Badge variant="secondary">{t('patients.inactive')}</Badge>
              )}
            </span>
          ) : (
            t('patients.patient')
          )
        }
        description={t('patients.detailsDescription')}
        actions={
          <div className="flex flex-wrap gap-2">
            {details ? (
              <>
                <Button type="button" variant="outline" onClick={() => setEditing(details)}>
                  <Pencil aria-hidden />
                  {t('patients.edit')}
                </Button>
                <Button type="button" variant="destructive" onClick={() => setIsDeleting(true)}>
                  <Trash2 aria-hidden />
                  {t('patients.delete')}
                </Button>
              </>
            ) : null}
            {backLink}
          </div>
        }
      />
      <EditPatientDialog patient={editing} onClose={() => setEditing(null)} />
      {/* Mounted only while asked: it reads the visit counts from the details as they are then. */}
      {details && isDeleting ? (
        <DeletePatientDialog
          patient={details}
          open
          onClose={() => setIsDeleting(false)}
          onDeleted={() => navigate(backTo, { replace: true })}
        />
      ) : null}

      <Tabs value={tab} onValueChange={(next) => setTab(next as PatientTab)} className="gap-4">
        <TabsList aria-label={t('patients.sections')} className="w-full sm:w-fit">
          {TABS.map(({ value, icon: Icon }) => (
            <TabsTrigger key={value} value={value} className="sm:px-3">
              <Icon aria-hidden className="hidden sm:block" />
              {t(`patients.tabs.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* Works, teeth and visits only need the id from the URL: they load alongside the
            patient. A failed patient load shows its error (with retry) in every tab. */}
        <TabsContent value="overview" className="flex flex-col gap-6">
          {/* First, when money is owed: record a payment without opening the Works tab. */}
          <PatientDuePayments patientId={patientId} />
          <AsyncState
            isLoading={patient.isPending}
            error={patient.isFetching ? undefined : (patient.error ?? undefined)}
            onRetry={() => void patient.refetch()}
            loadingFallback={<PatientInfoSkeleton label={t('common.loading')} />}
          >
            {details ? <PatientInfo patient={details} /> : null}
          </AsyncState>
        </TabsContent>
        {patient.isError ? (
          tab === 'overview' ? null : (
            <AsyncState
              error={patient.isFetching ? undefined : patient.error}
              onRetry={() => void patient.refetch()}
            >
              {null}
            </AsyncState>
          )
        ) : (
          <>
            <TabsContent value="works">
              <PatientWorks patientId={patientId} patient={details} />
            </TabsContent>
            <TabsContent value="teeth">
              <PatientTeeth patientId={patientId} patient={details} />
            </TabsContent>
            <TabsContent value="visits">
              <PatientVisits patientId={patientId} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </PageContainer>
  )
}

/** Same blocks as `PatientInfo` (4 stat cards, then the info card), so the page doesn't jump. */
function PatientInfoSkeleton({ label }: { label: string }) {
  return (
    <>
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </>
  )
}

function PatientInfo({ patient }: { patient: PatientDetails }) {
  const { t, intl, formatNumber } = useI18n()
  const age = ageFrom(patient.dateOfBirth, new Date())
  const { visits } = patient

  return (
    <>
      <section
        aria-label={t('patients.visitSummary')}
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard label={t('patients.totalVisits')} value={visits.total} icon={History} />
        <StatCard
          label={t('patients.completed')}
          value={visits.byStatus.COMPLETED}
          icon={CalendarCheck}
          tone="success"
          hint={
            visits.lastVisit
              ? t('patients.lastOn', { date: formatDateKey(visits.lastVisit, intl) })
              : undefined
          }
        />
        <StatCard
          label={t('patients.upcoming')}
          value={visits.byStatus.PENDING}
          icon={CalendarClock}
          tone="warning"
          hint={
            visits.nextVisit
              ? t('patients.nextOn', { date: formatDateKey(visits.nextVisit, intl) })
              : undefined
          }
        />
        <StatCard
          label={t('patients.missedCancelled')}
          value={visits.byStatus.MISSED + visits.byStatus.CANCELLED}
          icon={CalendarX}
          tone="danger"
        />
      </section>

      {/* Not tinted: on the patient page the balance shows as badges only (the patients table
          colours its rows). */}
      <Card data-balance={patientBalanceOf(patient.balance)}>
        <CardHeader className="flex flex-row flex-wrap items-center gap-2">
          <CardTitle>
            <h2>{t('patients.mainInfo')}</h2>
          </CardTitle>
          <PatientBalanceBadges balance={patient.balance} />
        </CardHeader>
        <CardContent>
          <DetailList
            className="sm:grid-cols-[10rem_1fr]"
            items={[
              { label: t('patients.fullName'), value: patient.fullName },
              {
                label: t('patients.fileNumber'),
                value: patient.fileNumber ? <bdi dir="ltr">{patient.fileNumber}</bdi> : null,
                mono: true,
              },
              {
                label: t('patients.phone'),
                value: patient.phone ? <bdi dir="ltr">{patient.phone}</bdi> : null,
              },
              { label: t('patients.motherName'), value: patient.motherName },
              {
                label: t('patients.dateOfBirth'),
                value: patient.dateOfBirth
                  ? age !== null
                    ? t('patients.dateWithAge', {
                        date: formatDateKey(patient.dateOfBirth, intl),
                        age: formatNumber(age),
                      })
                    : formatDateKey(patient.dateOfBirth, intl)
                  : null,
              },
              {
                label: t('patients.bloodType'),
                value: patient.bloodType ? (
                  <bdi dir="ltr">{BLOOD_TYPE_LABELS[patient.bloodType]}</bdi>
                ) : null,
              },
              {
                label: t('patients.firstVisit'),
                value: visits.firstVisit && formatDateKey(visits.firstVisit, intl),
              },
              {
                label: t('patients.patientSince'),
                value: formatTimestampDay(patient.createdAt, intl),
              },
              ...(patient.balance.due > 0
                ? [
                    {
                      label: t('patients.leftToPay'),
                      value: (
                        <span className={cn('font-medium', BALANCE_TONE.due.text)}>
                          {formatPrice(patient.balance.due, intl)}
                        </span>
                      ),
                    },
                  ]
                : []),
              ...(patient.balance.refund > 0
                ? [
                    {
                      label: t('patients.refundDue'),
                      value: (
                        <span className={cn('font-medium', BALANCE_TONE.refund.text)}>
                          {formatPrice(patient.balance.refund, intl)}
                        </span>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </CardContent>
      </Card>
    </>
  )
}

/** The patient's appointments — paginated, filters and page kept in the URL. */
function PatientVisits({ patientId }: { patientId: string }) {
  const { t } = useI18n()
  const { page, limit, get, update } = useListSearchParams(10)
  const status = get('status') as AppointmentStatus | undefined
  const doctorId = get('doctorId')
  const sort = (get('sort') as 'newest' | 'oldest' | undefined) ?? 'newest'
  // Only the visits' own filters: the URL also holds the open tab, which a reset must keep.
  const hasFilters = Boolean(status || doctorId || get('sort'))
  const reset = () => update({ status: undefined, doctorId: undefined, sort: undefined })

  const params = { page, limit, status, doctorId, sort }
  const visits = useQuery({
    queryKey: queryKeys.patients.visits(patientId, params),
    queryFn: ({ signal }) => listPatientVisits(patientId, params, signal),
    placeholderData: keepPreviousData,
  })
  const result = visits.data
  const doctorOptions = useDoctorOptions()

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t('patients.visits')}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div
          role="search"
          aria-label={t('patients.filterVisits')}
          className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center"
        >
          <FilterSelect
            label={t('patients.status')}
            value={status}
            options={statusOptions(t)}
            onChange={(value) => update({ status: value })}
          />
          <FilterSelect
            label={t('patients.doctor')}
            value={doctorId}
            options={doctorOptions}
            onChange={(value) => update({ doctorId: value })}
          />
          <FilterSelect
            label={t('common.sort')}
            value={sort}
            allLabel={null}
            options={dateSortOptions(t)}
            onChange={(value) => update({ sort: value === 'newest' ? undefined : value })}
          />
          {hasFilters ? (
            <Button variant="ghost" onClick={reset}>
              <FilterX aria-hidden />
              {t('common.reset')}
            </Button>
          ) : null}
        </div>

        <AsyncState
          error={visits.isError && !result ? visits.error : undefined}
          onRetry={() => void visits.refetch()}
        >
          <PatientVisitsTable rows={result?.data} isLoading={visits.isFetching} />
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
  )
}
