import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheck, Loader2, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import { CodeBlock, DetailList, formatDateTime } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { queryKeys } from '@/lib/query'
import {
  type ErrorLog,
  type ErrorLogListItem,
  getErrorLog,
  setErrorResolved,
} from '@/services/errorLogs'
import { toastApiError } from '@/services/toast'

import { requestLine, SOURCE_LABELS } from '../errorLabels'
import { SeverityBadge, StateBadge } from './ErrorBadges'

type ErrorLogDetailsProps = {
  log: ErrorLogListItem | null
  onClose: () => void
  /** A record was resolved / reopened: refresh the list and stats. */
  onChanged: () => void
}

/** Side panel for one system error; resolves / reopens it. */
export function ErrorLogDetails({ log, onClose, onChanged }: ErrorLogDetailsProps) {
  return (
    <Sheet open={log !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        {/* Keyed: a fresh panel (and detail request) per record. */}
        {log ? <ErrorLogPanel key={log.id} row={log} onChanged={onChanged} /> : null}
      </SheetContent>
    </Sheet>
  )
}

function ErrorLogPanel({ row, onChanged }: { row: ErrorLogListItem; onChanged: () => void }) {
  // The list row shows at once; the detail request adds the stack, the context and who hit it.
  const queryClient = useQueryClient()
  const detail = useQuery({
    queryKey: queryKeys.errorLogs.detail(row.id),
    queryFn: ({ signal }) => getErrorLog(row.id, signal),
  })
  const [override, setOverride] = useState<ErrorLog | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  /** The full record, once the detail (or a resolve / reopen) has answered. */
  const full = override ?? detail.data
  const log = full ?? row
  const isResolved = log.resolvedAt !== null
  const reporter = detail.data ? (detail.data.user?.email ?? null) : undefined

  async function toggleResolved() {
    setIsSaving(true)
    try {
      const updated = await setErrorResolved(log.id, !isResolved)
      const next = { ...updated, user: full?.user }
      setOverride(next)
      // Reopening this record later must not show the pre-change copy while it reloads.
      if (detail.data) queryClient.setQueryData(queryKeys.errorLogs.detail(log.id), next)
      toast.success(isResolved ? 'Error reopened' : 'Error marked as resolved')
      onChanged()
    } catch (error) {
      toastApiError(error, 'Could not update the error')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <>
      <SheetHeader>
        <div className="flex flex-wrap items-center gap-2 pe-8">
          <SeverityBadge severity={log.severity} />
          <StateBadge resolved={isResolved} />
        </div>
        <SheetTitle className="break-words">{log.message}</SheetTitle>
        <SheetDescription>{formatDateTime(log.createdAt)}</SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-5 px-4">
        <DetailList
          items={[
            { label: 'Source', value: SOURCE_LABELS[log.source] },
            { label: 'Error type', value: log.name, mono: true },
            { label: 'Code', value: log.code, mono: true },
            { label: 'Request', value: requestLine(log), mono: true },
            { label: 'HTTP status', value: log.status },
            {
              label: 'User',
              value:
                reporter === undefined ? (log.userId && detail.isPending ? '…' : null) : reporter,
            },
            { label: 'Request ID', value: log.requestId, mono: true },
            {
              label: 'Resolved',
              value: log.resolvedAt
                ? `${formatDateTime(log.resolvedAt)}${log.resolvedBy ? ` by ${log.resolvedBy.email}` : ''}`
                : null,
            },
            { label: 'Log ID', value: log.id, mono: true },
          ]}
        />
        {/* A failed detail request says so (with a retry) instead of looking like "no stack". */}
        <AsyncState
          isLoading={!full && detail.isPending}
          error={!full && detail.isError && !detail.isFetching ? detail.error : undefined}
          onRetry={() => void detail.refetch()}
          loadingFallback={<Skeleton className="h-40 w-full" aria-label="Loading details" />}
        >
          {full?.stack ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Stack trace</h3>
              <CodeBlock label="Stack trace">{full.stack}</CodeBlock>
            </section>
          ) : null}
          {full?.meta ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Context</h3>
              <CodeBlock label="Context">{JSON.stringify(full.meta, null, 2)}</CodeBlock>
            </section>
          ) : null}
        </AsyncState>
      </div>

      <SheetFooter>
        <Button
          variant={isResolved ? 'outline' : 'default'}
          onClick={() => void toggleResolved()}
          disabled={isSaving}
        >
          {isSaving ? (
            <Loader2 aria-hidden className="animate-spin" />
          ) : isResolved ? (
            <RotateCcw aria-hidden />
          ) : (
            <CircleCheck aria-hidden />
          )}
          {isResolved ? 'Reopen' : 'Mark as resolved'}
        </Button>
      </SheetFooter>
    </>
  )
}
