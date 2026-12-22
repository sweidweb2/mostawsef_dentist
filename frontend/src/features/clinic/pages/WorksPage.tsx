import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FilterX, Plus, RefreshCw, X } from 'lucide-react'

import {
  DataTablePagination,
  type FilterOption,
  FilterSelect,
  SearchInput,
} from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useListSearchParams } from '@/hooks/useListSearchParams'
import { type Translate, useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { getPatient } from '@/services/patients'
import {
  listWorks,
  type ListWorksParams,
  WORK_BALANCES,
  type WorkBalance,
  type WorkSort,
} from '@/services/works'

import { useDoctorOptions } from '../patients/useDoctorOptions'
import { useWorkCategories } from '../settings/useWorkCategories'
import { WorkDialog, type WorkDialogState } from '../works/WorkDialog'
import { WorkSheet } from '../works/WorkSheet'
import { WorksTable } from '../works/WorksTable'

const balanceOptions = (t: Translate): FilterOption[] =>
  WORK_BALANCES.map((value) => ({ value, label: t(`works.balance.${value}`) }))

const sortOptions = (t: Translate): FilterOption[] => [
  { value: 'newest', label: t('common.newestFirst') },
  { value: 'oldest', label: t('common.oldestFirst') },
]

/** URL keys that filter the list (`work` only opens the sheet, so it doesn't count). */
const FILTER_KEYS = ['search', 'patientId', 'doctorId', 'workCategoryId', 'balance', 'sort']

/**
 * Clinic · Works (public) — every treatment with its money, filterable and paginated. A row
 * opens the work in a side sheet (`?work=<id>`, so a link can open it directly) where its
 * payments are managed.
 */
export function WorksPage() {
  const { t } = useI18n()
  useDocumentTitle(t('works.title'))

  const { page, limit, get, update } = useListSearchParams()
  const search = get('search')
  const patientId = get('patientId')
  const doctorId = get('doctorId')
  const workCategoryId = get('workCategoryId')
  const balance = get('balance') as WorkBalance | undefined
  const sort = (get('sort') as WorkSort | undefined) ?? 'newest'
  const openWorkId = get('work') ?? null
  const hasFilters = FILTER_KEYS.some((key) => get(key) !== undefined)

  const params: ListWorksParams = {
    page,
    limit,
    search,
    patientId,
    doctorId,
    workCategoryId,
    balance,
    sort,
  }
  const works = useQuery({
    queryKey: queryKeys.works.list(params),
    queryFn: ({ signal }) => listWorks(params, signal),
    placeholderData: keepPreviousData,
  })
  const result = works.data

  // Name of the patient the list is narrowed to (from a patient's page).
  const patient = useQuery({
    queryKey: queryKeys.patients.detail(patientId ?? ''),
    queryFn: ({ signal }) => getPatient(patientId ?? '', signal),
    enabled: Boolean(patientId),
  })

  const doctorOptions = useDoctorOptions()
  const { categories } = useWorkCategories()
  const categoryOptions = useMemo(
    () => categories.map((c) => ({ value: c.id, label: c.name })),
    [categories],
  )

  const [dialog, setDialog] = useState<WorkDialogState>(null)

  // Opening/closing the sheet keeps the page the user is on.
  const openWork = (id: string | undefined) => update({ work: id, page })
  const clearFilters = () =>
    update(
      Object.fromEntries([
        ...FILTER_KEYS.map((key) => [key, undefined]),
        ['work', openWorkId ?? undefined],
      ]),
    )

  return (
    <PageContainer>
      <PageHeader
        title={t('works.title')}
        description={t('works.description')}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => void works.refetch()}
              disabled={works.isFetching}
            >
              <RefreshCw aria-hidden className={works.isFetching ? 'animate-spin' : undefined} />
              {t('common.refresh')}
            </Button>
            <Button
              onClick={() =>
                setDialog({
                  mode: 'create',
                  patient: patient.data
                    ? { ...patient.data, phone: patient.data.phone ?? null }
                    : undefined,
                })
              }
            >
              <Plus aria-hidden />
              {t('works.newWork')}
            </Button>
          </>
        }
      />

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div
            role="search"
            aria-label={t('works.table')}
            className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center"
          >
            {patientId ? (
              <Button
                variant="secondary"
                className="w-fit"
                onClick={() => update({ patientId: undefined })}
                aria-label={t('works.allPatients')}
              >
                {t('works.patientFilter', { name: patient.data?.fullName ?? '…' })}
                <X aria-hidden />
              </Button>
            ) : (
              <SearchInput
                label={t('works.search')}
                placeholder={t('works.searchPlaceholder')}
                value={search ?? ''}
                onChange={(value) => update({ search: value })}
              />
            )}
            <FilterSelect
              label={t('works.balanceFilter')}
              value={balance}
              options={balanceOptions(t)}
              onChange={(value) => update({ balance: value })}
            />
            <FilterSelect
              label={t('works.category')}
              value={workCategoryId}
              options={categoryOptions}
              onChange={(value) => update({ workCategoryId: value })}
            />
            <FilterSelect
              label={t('works.doctor')}
              value={doctorId}
              options={doctorOptions}
              onChange={(value) => update({ doctorId: value })}
            />
            <FilterSelect
              label={t('common.sort')}
              value={sort}
              allLabel={null}
              options={sortOptions(t)}
              onChange={(value) => update({ sort: value === 'newest' ? undefined : value })}
            />
            {hasFilters ? (
              <Button variant="ghost" onClick={clearFilters}>
                <FilterX aria-hidden />
                {t('common.reset')}
              </Button>
            ) : null}
          </div>

          <AsyncState
            error={works.isError && !result ? works.error : undefined}
            onRetry={() => void works.refetch()}
          >
            <WorksTable
              rows={result?.data}
              isLoading={works.isFetching}
              onOpen={(work) => openWork(work.id)}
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

      <WorkSheet
        workId={openWorkId}
        onClose={() => openWork(undefined)}
        onEdit={(work) => setDialog({ mode: 'edit', work })}
      />
      <WorkDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onSaved={(work) => {
          if (dialog?.mode === 'create') openWork(work.id)
        }}
        onDeleted={() => openWork(undefined)}
      />
    </PageContainer>
  )
}
