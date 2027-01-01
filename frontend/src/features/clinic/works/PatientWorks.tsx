import { type ReactNode, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileQuestion,
  HandCoins,
  History,
  ListChecks,
  Pencil,
  Plus,
  Stethoscope,
  Trash2,
} from 'lucide-react'
import { useLocation, useSearchParams } from 'react-router-dom'

import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import { ApiError } from '@/services/api'
import type { Patient } from '@/services/patients'
import { getWork, listWorks, type Work } from '@/services/works'

import { formatTimestampDay } from '../patients/format'
import { formatPrice } from '../settings/price'
import { WorkTeethOverview } from '../teeth/WorkTeeth'
import { BalanceBadge } from './BalanceBadge'
import { DeleteWorkDialog } from './DeleteWorkDialog'
import { PaymentForm } from './PaymentForm'
import { WorkDialog, type WorkDialogState } from './WorkDialog'
import { workTitle } from './workItems'
import { ItemsList, MoneySummary, PaymentsList, PaymentStatus } from './WorkSheet'
import { WorkTimeline } from './WorkTimeline'

const WORKS_PER_PAGE = 12

/**
 * The selected work, kept in the URL (`?work=`) so a reload keeps it. Switching replaces the
 * history entry and keeps the other params (the tab) and the router state (the list to go back
 * to). null = nothing chosen yet: the first work of the list is shown.
 */
function useSelectedWork() {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const select = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (id) next.set('work', id)
        else next.delete('work')
        return next
      },
      { replace: true, state },
    )
  return [params.get('work'), select] as const
}

/**
 * A patient's works, master–detail: the list at the start (left in English, right in Arabic),
 * the chosen work in the body — its money, items, teeth, payments and timeline. Stacked on
 * phones, the list first. Loads from `patientId` alone; "New work" waits for the patient.
 */
export function PatientWorks({ patientId, patient }: { patientId: string; patient?: Patient }) {
  const { t } = useI18n()
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<WorkDialogState>(null)
  const [selectedId, select] = useSelectedWork()
  const bodyRef = useRef<HTMLDivElement>(null)

  const params = { page, limit: WORKS_PER_PAGE, patientId }
  const works = useQuery({
    queryKey: queryKeys.works.list(params),
    queryFn: ({ signal }) => listWorks(params, signal),
    placeholderData: keepPreviousData,
  })
  const result = works.data
  const pages = result ? Math.max(1, Math.ceil(result.meta.total / WORKS_PER_PAGE)) : 1
  // A chosen work stays chosen even on another page of the list.
  const shownId = selectedId ?? result?.data[0]?.id ?? null

  function choose(id: string) {
    select(id)
    // Stacked (phones, tablets): bring the work into view under the list.
    if (!window.matchMedia('(min-width: 1024px)').matches) {
      bodyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <Card className="gap-4 lg:sticky lg:top-4">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>
            <h2>{t('patients.works')}</h2>
          </CardTitle>
          <Button
            variant="outline"
            size="sm"
            // Inactive patients keep their works (and pay for them) but get no new ones.
            disabled={!patient || !patient.isActive}
            title={patient && !patient.isActive ? t('works.newWorkInactive') : undefined}
            onClick={() => patient && setDialog({ mode: 'create', patient: { ...patient } })}
          >
            <Plus aria-hidden />
            {t('works.newWork')}
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <AsyncState
            error={works.isError && !result ? works.error : undefined}
            onRetry={() => void works.refetch()}
          >
            {!result ? (
              <div className="flex flex-col gap-2">
                {Array.from({ length: 3 }, (_, i) => (
                  <Skeleton key={i} className="h-20 w-full" />
                ))}
              </div>
            ) : result.data.length === 0 ? (
              <p className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                <ClipboardList className="size-6" aria-hidden />
                {t('patients.noWorks')}
              </p>
            ) : (
              <ul
                aria-label={t('workPanel.list')}
                aria-busy={works.isFetching}
                className={cn(
                  'flex flex-col gap-2 lg:max-h-[calc(100svh-14rem)] lg:overflow-y-auto',
                  works.isFetching && 'opacity-60 transition-opacity',
                )}
              >
                {result.data.map((work) => (
                  <li key={work.id}>
                    <WorkListItem
                      work={work}
                      isSelected={work.id === shownId}
                      onSelect={() => choose(work.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {result && pages > 1 ? (
              <div className="flex items-center justify-end gap-2 text-sm">
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={t('dataTable.previousPage')}
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft aria-hidden className="rtl:-scale-x-100" />
                </Button>
                <span className="tabular-nums">{t('dataTable.page', { page: String(page) })}</span>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={t('dataTable.nextPage')}
                  disabled={page >= pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight aria-hidden className="rtl:-scale-x-100" />
                </Button>
              </div>
            ) : null}
          </AsyncState>
        </CardContent>
      </Card>

      <div ref={bodyRef} className="scroll-mt-4">
        {shownId ? (
          <WorkBody
            key={shownId}
            workId={shownId}
            onEdit={(work) => setDialog({ mode: 'edit', work })}
            onDeleted={() => select(null)}
          />
        ) : result && result.data.length > 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t('workPanel.pick')}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <WorkDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onSaved={(work) => select(work.id)}
        onDeleted={() => select(null)}
      />
    </div>
  )
}

/** Most items a list card names; the rest are counted ("+2 more"). */
const CARD_ITEMS = 3

/**
 * A work's items as a title: each name isolated (`dir="auto"`), so Arabic and Latin names keep
 * their own order instead of mixing into one run of text.
 */
function WorkTitle({ work }: { work: Work }) {
  return (
    <>
      {work.items.map((item, i) => (
        <span key={item.id}>
          {i > 0 ? ' + ' : null}
          <bdi dir="auto">{item.workCategory.name}</bdi>
          {item.quantity > 1 ? (
            <>
              {' '}
              <bdi dir="ltr">×{item.quantity}</bdi>
            </>
          ) : null}
        </span>
      ))}
    </>
  )
}

/** Bar fill per balance: still owed amber, settled green, overpaid blue. */
const BAR_FILL = {
  due: 'bg-action-warning',
  settled: 'bg-action-success',
  refund: 'bg-action-info',
} as const

/** Paid out of the total as a thin bar (fills from the reading start). */
function PaidBar({ work, className }: { work: Work; className?: string }) {
  const percent = work.total > 0 ? Math.min(100, Math.max(0, (work.paid / work.total) * 100)) : 100
  return (
    <span
      aria-hidden
      className={cn('block h-1.5 overflow-hidden rounded-full bg-muted', className)}
    >
      <span
        className={cn('block h-full rounded-full', BAR_FILL[work.balance])}
        style={{ width: `${percent}%` }}
      />
    </span>
  )
}

/**
 * One work in the list, as a small receipt: date, doctor and balance on top; one line per item
 * (the name at the start, quantity and amount in their own column at the end, so names in either
 * language never run into the numbers); then paid / total with a bar.
 */
function WorkListItem({
  work,
  isSelected,
  onSelect,
}: {
  work: Work
  isSelected: boolean
  onSelect: () => void
}) {
  const { t, intl } = useI18n()
  const date = formatTimestampDay(work.createdAt, intl)
  const shown = work.items.slice(0, CARD_ITEMS)
  const more = work.items.length - shown.length
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={isSelected ? 'true' : undefined}
      aria-label={`${workTitle(work)}, ${date}`}
      data-balance={work.balance}
      className={cn(
        'flex w-full flex-col rounded-xl border bg-card text-start text-sm shadow-xs outline-none transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring',
        isSelected && 'border-primary bg-primary/5 ring-1 ring-primary hover:border-primary',
      )}
    >
      <span className="flex items-start justify-between gap-2 px-3 pt-3 pb-2">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-semibold">{date}</span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Stethoscope className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{work.doctor.name}</span>
          </span>
        </span>
        <BalanceBadge work={work} className="shrink-0" />
      </span>

      <ul className="mx-3 flex flex-col gap-1.5 border-y border-dashed py-2">
        {shown.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-3">
            <bdi dir="auto" className="min-w-0 leading-snug">
              {item.workCategory.name}
            </bdi>
            <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
              {item.quantity > 1 ? (
                <span className="rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">
                  <bdi dir="ltr">×{item.quantity}</bdi>
                </span>
              ) : null}
              <span className="font-medium">{formatPrice(item.amount, intl)}</span>
            </span>
          </li>
        ))}
        {more > 0 ? (
          <li className="text-xs text-muted-foreground">
            {t('workPanel.moreItems', { count: String(more) })}
          </li>
        ) : null}
      </ul>

      <span className="flex flex-col gap-1.5 px-3 pt-2 pb-3">
        <span className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
          <span className="text-muted-foreground">
            {t('works.paid')}: {formatPrice(work.paid, intl)}
          </span>
          <span className="font-semibold">
            {t('works.total')}: {formatPrice(work.total, intl)}
          </span>
        </span>
        <PaidBar work={work} />
      </span>
    </button>
  )
}

/** A titled part of a work body tab (the items, above their teeth). */
function BodySection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="font-medium">
        {title}
      </h3>
      {children}
    </section>
  )
}

/** The work body's sections, one tab each (`?section=`; no param = the items). */
const SECTIONS = [
  { value: 'items', icon: ListChecks },
  { value: 'timeline', icon: History },
  { value: 'payments', icon: HandCoins },
] as const
type WorkSection = (typeof SECTIONS)[number]['value']

const isWorkSection = (value: string | null): value is WorkSection =>
  SECTIONS.some((section) => section.value === value)

/**
 * The open section of the work body, kept in the URL like the work itself: a reload keeps it, and
 * it stays open when another work is chosen. Switching replaces the history entry and keeps the
 * other params and the router state.
 */
function useWorkSection() {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const raw = params.get('section')
  const section: WorkSection = isWorkSection(raw) ? raw : 'items'
  const setSection = (next: WorkSection) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev)
        if (next === 'items') out.delete('section')
        else out.set('section', next)
        return out
      },
      { replace: true, state },
    )
  return [section, setSection] as const
}

/**
 * The chosen work: its header and money, then one tab per section — items (with their teeth),
 * timeline, payments.
 */
function WorkBody({
  workId,
  onEdit,
  onDeleted,
}: {
  workId: string
  onEdit: (work: Work) => void
  onDeleted: () => void
}) {
  const { t, intl } = useI18n()
  const [section, setSection] = useWorkSection()
  const [isDeleting, setIsDeleting] = useState(false)
  const work = useQuery({
    queryKey: queryKeys.works.detail(workId),
    queryFn: ({ signal }) => getWork(workId, signal),
  })
  const data = work.data

  if (work.error instanceof ApiError && work.error.status === 404) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-sm">
          <FileQuestion className="size-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">{t('works.notFound')}</p>
          <p className="text-muted-foreground">{t('works.notFoundHint')}</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card aria-labelledby="work-body-title">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <CardTitle>
            <h2 id="work-body-title" className="text-lg leading-snug">
              {data ? <WorkTitle work={data} /> : t('works.details')}
            </h2>
          </CardTitle>
          {data ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <BalanceBadge work={data} />
              <span className="flex items-center gap-1.5">
                <Stethoscope className="size-4" aria-hidden />
                {data.doctor.name} · {formatTimestampDay(data.createdAt, intl)}
              </span>
            </p>
          ) : null}
        </div>
        {data ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => onEdit(data)}>
              <Pencil aria-hidden />
              {t('works.editWork')}
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setIsDeleting(true)}>
              <Trash2 aria-hidden />
              {t('works.deleteWork')}
            </Button>
            <DeleteWorkDialog
              work={data}
              open={isDeleting}
              onClose={() => setIsDeleting(false)}
              onDeleted={onDeleted}
            />
          </div>
        ) : null}
      </CardHeader>
      <CardContent>
        <AsyncState
          isLoading={work.isPending}
          error={work.isFetching ? undefined : (work.error ?? undefined)}
          onRetry={() => void work.refetch()}
          loadingFallback={<WorkBodySkeleton />}
        >
          {data ? (
            <div className="flex flex-col gap-6">
              <MoneySummary work={data} />
              <Tabs
                value={section}
                onValueChange={(next) => setSection(next as WorkSection)}
                className="gap-4"
              >
                <TabsList aria-label={t('workPanel.sections')} className="w-full sm:w-fit">
                  {SECTIONS.map(({ value, icon: Icon }) => (
                    <TabsTrigger key={value} value={value} className="sm:px-3">
                      <Icon aria-hidden className="hidden sm:block" />
                      {t(`workPanel.tabs.${value}`)}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <TabsContent value="items" className="flex flex-col gap-6">
                  <BodySection id="work-items" title={t('workPanel.items')}>
                    <ItemsList work={data} />
                  </BodySection>
                  {data.items.some((item) => item.teeth.length > 0) ? (
                    <>
                      <Separator />
                      <WorkTeethOverview work={data} />
                    </>
                  ) : null}
                </TabsContent>
                <TabsContent value="timeline">
                  <WorkTimeline work={data} />
                </TabsContent>
                <TabsContent value="payments" className="flex flex-col gap-3">
                  <PaymentStatus work={data} />
                  {data.balance === 'due' ? <PaymentForm key={data.paid} work={data} /> : null}
                  {data.balance === 'refund' ? (
                    <PaymentForm key={data.paid} work={data} type="REFUND" />
                  ) : null}
                  <PaymentsList work={data} />
                </TabsContent>
              </Tabs>
            </div>
          ) : null}
        </AsyncState>
      </CardContent>
    </Card>
  )
}

function WorkBodySkeleton() {
  const { t } = useI18n()
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('common.loading')}
      className="flex flex-col gap-6"
    >
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  )
}
